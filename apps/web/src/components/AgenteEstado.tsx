import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient, type Query } from "@tanstack/react-query";
import axios from "axios";
import { apiClient } from "../api/client";
import { useAgentStatus } from "../api/devices";
import { useConexionStore } from "../store/conexion.store";

/**
 * Insignia «Agente activo · en tiempo real» del encabezado (nucleo hexagonal con ondas a los lados).
 *  - Activo (cian): todo responde. Siempre dice «Agente activo · en tiempo real» (el usuario no quiere
 *    un estado «Transmitiendo»).
 *  - Inactivo (rojo): la API no responde, el tiempo real lleva mas de 20 s caido o un agente que
 *    sincroniza con esta API lleva mas de 2 min sin hacerlo. Muestra un aviso con «Reintentar ahora».
 * Al pasar el cursor (o con el teclado) muestra el estado de cada servicio y la ultima actividad.
 */

const WS_GRACIA_MS = 20_000;
const AGENTE_ATRASO_MS = 120_000;
const AGENTE_RECIENTE_MS = 24 * 3600_000;

// Ademas de los agentes de esta API, /devices/agent-status trae los de las sedes Gravix (red/gravix-proxy).
const NOMBRE_AGENTE: Record<string, string> = {
  tec3: "Agente TEC 3",
  "igss-escuintla": "Agente Escuintla (EBO)",
  "igss-escuintla-directo": "Agente Escuintla (directo)",
};
const nombreAgente = (k: string) => NOMBRE_AGENTE[k] ?? `Agente ${k}`;

/** Que esta haciendo la app, segun la consulta en curso. */
function queHace(key: readonly unknown[]): string {
  const [a, b] = key as string[];
  if (a === "devices") return b === "agent-status" ? "consultando a los agentes" : "actualizando lecturas de equipos";
  if (a === "areas") return "actualizando las áreas";
  if (a === "centro") return "consultando el monitoreo central";
  if (a === "red") return "consultando las sedes";
  if (a === "pilot" || a === "calidad") return "sincronizando Gravix";
  if (a === "agents") return "consultando a los agentes";
  if (a === "automations") return "cargando automatizaciones";
  if (a === "device-history") return "cargando tendencias";
  if (a === "site-events") return "consultando eventos";
  if (a === "users" || a === "access") return "verificando usuarios y permisos";
  return "cargando datos";
}

/** Texto del registro cuando la consulta termina. */
const hecho = (t: string) =>
  t
    .replace("actualizando lecturas de equipos", "Lecturas de equipos actualizadas")
    .replace("actualizando las áreas", "Áreas actualizadas")
    .replace("consultando el monitoreo central", "Monitoreo central consultado")
    .replace("consultando las sedes", "Sedes consultadas")
    .replace("sincronizando Gravix", "Gravix sincronizado")
    .replace("consultando a los agentes", "Agentes consultados")
    .replace("cargando automatizaciones", "Automatizaciones cargadas")
    .replace("cargando tendencias", "Tendencias cargadas")
    .replace("consultando eventos", "Eventos consultados")
    .replace("verificando usuarios y permisos", "Usuarios y permisos verificados")
    .replace("enviando un comando", "Comando enviado")
    .replace("cargando datos", "Datos cargados");

const silenciosa = (q: Query) => (q.meta as { silencioso?: boolean } | undefined)?.silencioso === true;

const hora = (d: Date) => d.toLocaleTimeString("es-GT", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

function hace(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `hace ${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h`;
}

export default function AgenteEstado() {
  const queryClient = useQueryClient();
  const ws = useConexionStore((s) => s.ws);
  const wsDesde = useConexionStore((s) => s.desde);
  const agentes = useAgentStatus();
  const salud = useQuery({
    queryKey: ["salud-api"],
    queryFn: async () => {
      try {
        await apiClient.get("/auth/me");
      } catch (e) {
        // Cualquier respuesta HTTP menor a 500 significa que la API esta viva.
        if (axios.isAxiosError(e) && e.response && e.response.status < 500) return true;
        throw e;
      }
      return true;
    },
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    retry: 1,
    meta: { silencioso: true },
  });

  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setAhora(Date.now()), 5_000);
    return () => window.clearInterval(id);
  }, []);

  // Registro de lo ultimo que trajo o envio la app (se ve en el detalle al pasar el cursor).
  const [registro, setRegistro] = useState<{ hora: string; txt: string }[]>([]);
  useEffect(() => {
    const anotar = (txt: string) =>
      setRegistro((r) => (r[0]?.txt === txt ? [{ hora: hora(new Date()), txt }, ...r.slice(1)] : [{ hora: hora(new Date()), txt }, ...r].slice(0, 3)));
    const offQ = queryClient.getQueryCache().subscribe((ev) => {
      if (ev.type === "updated" && ev.action.type === "success" && !silenciosa(ev.query)) anotar(hecho(queHace(ev.query.queryKey)));
    });
    const offM = queryClient.getMutationCache().subscribe((ev) => {
      if (ev.type === "updated" && ev.mutation?.state.status === "success") anotar("Comando enviado");
    });
    return () => {
      offQ();
      offM();
    };
  }, [queryClient]);

  // Servicios.
  const apiCaida = salud.isError;
  const wsCaido = ws === "desconectado" && ahora - wsDesde > WS_GRACIA_MS;
  const recientes = (agentes.data ?? []).filter((a) => a.syncedAt && ahora - new Date(a.syncedAt).getTime() < AGENTE_RECIENTE_MS);
  const atrasados = recientes.filter((a) => ahora - new Date(a.syncedAt).getTime() > AGENTE_ATRASO_MS);
  const inactivo = apiCaida || wsCaido || atrasados.length > 0;
  const motivo = apiCaida
    ? "la API no responde"
    : wsCaido
      ? "sin conexión en tiempo real"
      : atrasados.length
        ? `${nombreAgente(atrasados[0].buildingKey)} sin sincronizar`
        : "";

  const servicios = [
    { nombre: "API Nodivo", ok: !apiCaida, estado: apiCaida ? "sin respuesta" : "en línea" },
    {
      nombre: "Tiempo real",
      ok: ws === "conectado",
      aviso: ws !== "conectado" && !wsCaido,
      estado: ws === "conectado" ? "conectado" : ws === "conectando" ? "conectando…" : wsCaido ? "desconectado · reintentando" : "reconectando…",
    },
    ...recientes.map((a) => {
      const atraso = ahora - new Date(a.syncedAt).getTime();
      return { nombre: nombreAgente(a.buildingKey), ok: atraso <= AGENTE_ATRASO_MS, estado: `sincronizó ${hace(atraso)}` };
    }),
  ];

  const color = inactivo ? "#ef4444" : "#22d3ee";
  const vel = "1.8s";
  const ola = "2.1s";
  const paso = 0.7;

  // Detalle al pasar el cursor o con el teclado. Se cierra con una pequeña espera para poder llevar el
  // cursor de la insignia al panel sin que desaparezca.
  const anclaRef = useRef<HTMLDivElement | null>(null);
  const cierreRef = useRef<number | null>(null);
  const [detalle, setDetalle] = useState<{ top: number; right: number } | null>(null);
  const abrirDetalle = () => {
    if (cierreRef.current !== null) window.clearTimeout(cierreRef.current);
    cierreRef.current = null;
    const r = anclaRef.current?.getBoundingClientRect();
    if (r) setDetalle({ top: r.bottom + 10, right: Math.max(8, window.innerWidth - r.right) });
  };
  const cerrarDetalle = () => {
    if (cierreRef.current !== null) window.clearTimeout(cierreRef.current);
    cierreRef.current = window.setTimeout(() => setDetalle(null), 150);
  };
  useEffect(() => () => { if (cierreRef.current !== null) window.clearTimeout(cierreRef.current); }, []);

  const reintentar = () => {
    void salud.refetch();
    void agentes.refetch();
    void queryClient.invalidateQueries();
  };

  return (
    <>
      <div
        ref={anclaRef}
        className="relative"
        onMouseEnter={abrirDetalle}
        onMouseLeave={cerrarDetalle}
        onFocus={abrirDetalle}
        onBlur={cerrarDetalle}
      >
        <button
          type="button"
          aria-describedby="ag-detalle"
          aria-expanded={detalle !== null}
          className={`flex min-h-[42px] min-w-[220px] items-center gap-3 rounded-[10px] border py-0 pl-1.5 pr-4 text-left transition-[background,border-color,box-shadow] duration-300 ${
            inactivo
              ? "border-red-500/60 bg-red-950/55 shadow-[0_0_22px_rgba(239,68,68,.3)]"
              : "border-cyan-400/30 bg-slate-900/55 shadow-[0_0_14px_rgba(34,211,238,.1)]"
          }`}
        >
          <span aria-hidden="true" className="relative grid h-9 w-14 place-items-center">
            <svg width="56" height="36" viewBox="0 0 56 36" fill="none" className="absolute inset-0 overflow-visible">
              {!inactivo &&
                [0, 1, 2].map((i) => (
                  <g key={i}>
                    <path d="M15 9a13 13 0 000 18" stroke={color} strokeWidth="1.8" strokeLinecap="round" className="ag-ola ag-ola-izq" style={{ animationDuration: ola, animationDelay: `${i * paso}s` }} />
                    <path d="M41 9a13 13 0 010 18" stroke={color} strokeWidth="1.8" strokeLinecap="round" className="ag-ola ag-ola-der" style={{ animationDuration: ola, animationDelay: `${i * paso}s` }} />
                  </g>
                ))}
              <path
                d="M22 5h12l6 13-6 13H22l-6-13z"
                stroke={color}
                strokeWidth="1.8"
                strokeDasharray={inactivo ? "6 5" : undefined}
                className={inactivo ? undefined : "ag-hex"}
                style={{ animationDuration: vel, filter: `drop-shadow(0 0 3px ${color})` }}
              />
            </svg>
            <span
              className={`relative h-2.5 w-2.5 rounded-full ${inactivo ? "ag-alarma" : "ag-nucleo"}`}
              style={{ background: color, boxShadow: `0 0 12px ${color}`, animationDuration: inactivo ? "1s" : vel }}
            />
          </span>
          <span className="min-w-0 leading-tight" role="status" aria-live="polite">
            <b className={`block text-xs font-bold ${inactivo ? "text-red-200" : "text-slate-100"}`}>
              {inactivo ? "Agente inactivo" : "Agente activo"}
            </b>
            <span className={`block max-w-[160px] truncate text-[10px] ${inactivo ? "text-red-300" : "text-slate-400"}`}>
              {inactivo ? motivo : "en tiempo real"}
            </span>
          </span>
        </button>

      </div>

      {/* El detalle va en un portal fijo para quedar encima de todo (p. ej. el panel de Gravix). */}
      {detalle &&
        createPortal(
        <div
          id="ag-detalle"
          role="tooltip"
          onMouseEnter={abrirDetalle}
          onMouseLeave={cerrarDetalle}
          style={{ top: detalle.top, right: detalle.right }}
          className="ag-detalle fixed z-[90] w-80 rounded-xl border border-[#1e3a5f] bg-[#071225] p-3.5 shadow-2xl shadow-black/60"
        >
          <b className="block text-[13px] text-slate-50">Estado de los servicios</b>
          <p className="mb-2.5 mt-1 text-xs leading-snug text-slate-400">
            Si un servicio deja de responder, la insignia se pone en rojo sola.
          </p>
          {servicios.map((s) => (
            <div key={s.nombre} className="flex min-h-[28px] items-center gap-2 text-xs">
              <span className={`h-2 w-2 rounded-full ${s.ok ? "bg-emerald-500 shadow-[0_0_8px_#22c55e]" : "aviso" in s && s.aviso ? "bg-amber-400" : "bg-red-500 shadow-[0_0_8px_#ef4444]"}`} />
              <span className="flex-1 text-slate-200">{s.nombre}</span>
              <span className={`font-semibold ${s.ok ? "text-emerald-400" : "aviso" in s && s.aviso ? "text-amber-300" : "text-red-400"}`}>{s.estado}</span>
            </div>
          ))}
          <div className="mt-2.5 border-t border-[#14233d] pt-2.5">
            <b className="mb-1 block text-[11px] text-slate-400">Última actividad</b>
            {registro.length === 0 && <p className="text-[11px] text-slate-500">Todavía nada en esta sesión.</p>}
            {registro.map((r, i) => (
              <div key={`${r.hora}-${i}`} className="flex gap-2 text-[11px] leading-relaxed text-slate-300">
                <span className="font-mono text-slate-500">{r.hora}</span>
                {r.txt}
              </div>
            ))}
          </div>
        </div>,
          document.body,
        )}

      <AvisoInactivo visible={inactivo} motivo={motivo} onReintentar={reintentar} />
    </>
  );
}

/**
 * Franja roja bajo el encabezado cuando el agente esta inactivo. Se dibuja en el elemento
 * #aviso-agente que deja el encabezado (Devices.tsx) justo debajo de su primera fila.
 */
function AvisoInactivo({ visible, motivo, onReintentar }: { visible: boolean; motivo: string; onReintentar: () => void }) {
  const [destino, setDestino] = useState<HTMLElement | null>(null);
  useEffect(() => setDestino(document.getElementById("aviso-agente")), []);
  if (!visible || !destino) return null;
  return createPortal(
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-t border-red-400/35 bg-gradient-to-r from-red-900/70 to-red-950/50 px-6 py-2.5 text-[13px] text-red-100"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2" aria-hidden="true">
        <path d="M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" />
      </svg>
      <b className="text-red-50">Agente inactivo:</b>
      <span>{motivo}. Los datos en pantalla pueden estar desactualizados; se reintenta solo.</span>
      <button
        type="button"
        onClick={onReintentar}
        className="ml-auto min-h-[34px] rounded-lg border border-red-400/50 bg-red-950/60 px-3 text-xs font-semibold text-red-50 hover:bg-red-900"
      >
        Reintentar ahora
      </button>
    </div>,
    destino,
  );
}
