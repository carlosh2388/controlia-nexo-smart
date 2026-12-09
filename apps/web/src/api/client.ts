import axios from "axios";
import { useAuthStore } from "../store/auth.store";

/**
 * Abierta por HTTPS, la web no puede pedir datos a una API "http://" (el navegador lo bloquea):
 * usa la misma direccion de la pagina y nginx pasa /api a la API (ver apps/web/https.conf.tpl).
 */
export function mismoOrigenSiHttps(url: string): string {
  if (typeof window === "undefined" || window.location.protocol !== "https:") return url;
  try {
    const u = new URL(url, window.location.href);
    if (u.protocol === "http:") return `https://${window.location.host}${u.pathname}`;
    if (u.protocol === "ws:") return `wss://${window.location.host}${u.pathname}`;
  } catch {
    /* url invalida: se deja igual */
  }
  return url;
}

export const API_BASE_URL = mismoOrigenSiHttps(import.meta.env.VITE_API_URL ?? "http://localhost:3000/api/v1");

export const apiClient = axios.create({ baseURL: API_BASE_URL });

apiClient.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/**
 * Sesion abierta hasta que el usuario presiona "Salir":
 *  - Cada renovacion guarda el acceso Y la llave de renovacion nueva (el servidor invalida la anterior).
 *  - El acceso se renueva solo 2 min antes de vencer, aunque nadie toque la pantalla (modo sala de control).
 *  - Solo se cierra la sesion si el servidor rechaza la llave de renovacion (401/403). Si la API se esta
 *    reiniciando o la red falla, se reintenta despues sin sacar al usuario.
 *  - Las pestañas comparten la sesion: si otra pestaña renovo, se usa su llave nueva.
 */
const CLAVE_SESION = "siasa-iot-auth";
let refreshPromise: Promise<string> | null = null;

/** Lee la sesion que dejo otra pestaña en localStorage (zustand persist no sincroniza solo). */
function releerSesion() {
  try {
    void useAuthStore.persist.rehydrate();
  } catch {
    /* sin localStorage: se sigue con lo que hay en memoria */
  }
}

async function pedirRenovacion(refreshToken: string) {
  const { data } = await axios.post<{ accessToken: string; refreshToken: string }>(`${API_BASE_URL}/auth/refresh`, { refreshToken });
  const st = useAuthStore.getState();
  if (st.user) st.setSession({ accessToken: data.accessToken, refreshToken: data.refreshToken ?? refreshToken, user: st.user });
  else st.setAccessToken(data.accessToken);
  return data.accessToken;
}

async function refreshAccessToken(): Promise<string> {
  const usada = useAuthStore.getState().refreshToken;
  if (!usada) {
    useAuthStore.getState().clear();
    throw new Error("Sesion expirada");
  }
  try {
    return await pedirRenovacion(usada);
  } catch (e) {
    const status = axios.isAxiosError(e) ? e.response?.status : undefined;
    if (status !== 401 && status !== 403) throw e; // API reiniciando o sin red: no se cierra la sesion
    // Otra pestaña pudo renovar antes y dejar una llave nueva: se usa esa.
    await new Promise((r) => setTimeout(r, 300));
    releerSesion();
    const actual = useAuthStore.getState().refreshToken;
    if (actual && actual !== usada) return pedirRenovacion(actual);
    useAuthStore.getState().clear();
    throw e;
  }
}

function renovar() {
  refreshPromise ??= refreshAccessToken().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && original && !original._retry) {
      original._retry = true;
      try {
        const newToken = await renovar();
        original.headers.Authorization = `Bearer ${newToken}`;
        return apiClient(original);
      } catch (refreshError) {
        return Promise.reject(refreshError);
      }
    }
    return Promise.reject(error);
  },
);

/* ---------------------------------------------------------------- renovacion automatica */

/** Segundos que le quedan al token de acceso (lee "exp" del JWT). */
function segundosRestantes(token: string | null) {
  if (!token) return null;
  try {
    const p = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof p.exp === "number" ? p.exp - Date.now() / 1000 : null;
  } catch {
    return null;
  }
}

let temporizador: number | null = null;

function programar() {
  if (temporizador !== null) window.clearTimeout(temporizador);
  temporizador = null;
  const st = useAuthStore.getState();
  if (!st.refreshToken) return;
  const resta = segundosRestantes(st.accessToken);
  // 2 min antes de vencer (minimo 5 s); si no se puede leer, cada 5 min.
  const ms = resta === null ? 5 * 60_000 : Math.max(5_000, (resta - 120) * 1000);
  temporizador = window.setTimeout(() => {
    renovar()
      .catch(() => undefined)
      .finally(() => {
        // Si fallo por red o API caida, se vuelve a intentar en 30 s.
        if (useAuthStore.getState().refreshToken && (segundosRestantes(useAuthStore.getState().accessToken) ?? 0) < 130) {
          temporizador = window.setTimeout(programar, 30_000);
        } else programar();
      });
  }, ms);
}

if (typeof window !== "undefined") {
  useAuthStore.subscribe((st, antes) => {
    if (st.accessToken !== antes.accessToken || st.refreshToken !== antes.refreshToken) programar();
  });
  // Otra pestaña cambio la sesion (renovo o salio).
  window.addEventListener("storage", (e) => {
    if (e.key === CLAVE_SESION) releerSesion();
  });
  // Al volver a la pestaña o despertar la PC: renovar si el acceso ya vencio o esta por vencer.
  const alVolver = () => {
    if (document.visibilityState !== "visible") return;
    const st = useAuthStore.getState();
    if (st.refreshToken && (segundosRestantes(st.accessToken) ?? 0) < 130) renovar().catch(() => undefined);
    else programar();
  };
  document.addEventListener("visibilitychange", alVolver);
  window.addEventListener("focus", alVolver);
  window.addEventListener("online", alVolver);
  programar();
}
