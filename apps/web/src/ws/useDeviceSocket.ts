import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "../store/auth.store";
import { mismoOrigenSiHttps } from "../api/client";
import { useConexionStore } from "../store/conexion.store";

// Una ruta relativa (ej. "/ws", Gravix de sede detras de nginx) se arma con el host desde el que se abrio la web.
// Abierta por HTTPS, un "ws://" se cambia a wss:// del mismo host (nginx lo pasa a la API).
const RAW_WS_URL: string = import.meta.env.VITE_WS_URL ?? "ws://localhost:3000/ws";
const WS_URL = RAW_WS_URL.startsWith("/")
  ? `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}${RAW_WS_URL}`
  : mismoOrigenSiHttps(RAW_WS_URL);

interface DeviceStateMessage {
  type: "device.state";
  deviceId: string;
  state: string;
  rawPayload?: string;
}

/**
 * Se conecta al WebSocket del backend y refresca la cache de dispositivos cuando llega un cambio de estado.
 * Si la conexion se cae, reintenta sola (5 s, 10 s... hasta 30 s) y deja el estado en useConexionStore
 * para el indicador del agente del encabezado.
 */
export function useDeviceSocket() {
  // Solo importa si hay sesion; el token se lee al conectar (asi la renovacion no corta el WebSocket
  // y cada reconexion usa el token vigente, no uno vencido).
  const conSesion = useAuthStore((s) => !!s.accessToken);
  const queryClient = useQueryClient();
  const refreshTimer = useRef<number | null>(null);
  const lastRefreshAt = useRef(0);

  useEffect(() => {
    if (!conSesion) return;

    const setWs = useConexionStore.getState().setWs;
    let socket: WebSocket | null = null;
    let reintento: number | null = null;
    let espera = 5_000;
    let cerrado = false;
    const refreshDelayMs = 1_500;

    const refreshDeviceData = () => {
      lastRefreshAt.current = Date.now();
      refreshTimer.current = null;
      queryClient.invalidateQueries({ queryKey: ["devices"] });
      queryClient.invalidateQueries({ queryKey: ["areas"] });
    };

    const scheduleRefresh = () => {
      if (refreshTimer.current !== null) return;

      const elapsedMs = Date.now() - lastRefreshAt.current;
      if (elapsedMs >= refreshDelayMs) {
        refreshDeviceData();
        return;
      }

      refreshTimer.current = window.setTimeout(refreshDeviceData, refreshDelayMs - elapsedMs);
    };

    const conectar = () => {
      setWs("conectando");
      const token = useAuthStore.getState().accessToken ?? "";
      const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
      socket = ws;
      ws.onopen = () => {
        espera = 5_000;
        setWs("conectado");
        // Lo que cambio mientras no habia conexion.
        if (reintento !== null || lastRefreshAt.current > 0) scheduleRefresh();
      };
      ws.onclose = () => {
        if (cerrado) return;
        setWs("desconectado");
        reintento = window.setTimeout(conectar, espera);
        espera = Math.min(espera * 2, 30_000);
      };
      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data) as DeviceStateMessage;
          if (message.type === "device.state") {
            scheduleRefresh();
          }
        } catch {
          // mensaje no reconocido, se ignora
        }
      };
    };
    conectar();

    return () => {
      cerrado = true;
      if (reintento !== null) window.clearTimeout(reintento);
      if (refreshTimer.current !== null) {
        window.clearTimeout(refreshTimer.current);
        refreshTimer.current = null;
      }
      socket?.close();
    };
  }, [conSesion, queryClient]);
}
