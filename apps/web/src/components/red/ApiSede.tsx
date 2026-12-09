import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient, API_BASE_URL } from "../../api/client";
import { extractErrorMessage } from "../../api/errors";

/**
 * "API de la sede": publica lo que leen los Agentes Go directos en el mismo formato JSON que api-SIASA
 * (v1 por defecto, o v2) para que lo consuma un sistema de afuera con su propia x-api-key.
 *  - Centro de mando: /red/sedes/:id/api (si la sede tiene Gravix, la configuracion vive en la sede).
 *  - Gravix de sede: /sede/api.
 * Nada cambia hacia afuera hasta "Guardar y publicar"; cada cambio queda en el historial.
 */

type Campo = "area" | "building" | "floor" | "group" | "room" | "fase_energy" | "capacity" | "code_inventory";
interface EquipoCfg { on?: boolean; idV1?: string; nombreV1?: string; serie?: string; nombreV2?: string; code?: string; vigilante?: boolean; ficha?: Partial<Record<Campo, string>> }
interface Config { version: number; publicada: boolean; permitirParam: boolean; incluirOffline: boolean | null; responder503: boolean; edadMaxS: number; campos: string[]; grupos: string[]; equipos: Record<string, EquipoCfg>; updatedBy: string | null; updatedAt: string | null }
interface Equipo {
  id: string; nombre: string; tipo: "pm" | "ion" | "gen"; agente: string; host: string; via: string; online: boolean; actualizado: string | null; on: boolean; tieneSenales: boolean;
  porOmision: { idV1: string; nombreV1: string; serie: string; nombreV2: string; ficha: Partial<Record<Campo, string | number>> };
  valor: { idV1: string; nombreV1: string; serie: string; nombreV2: string; code: string; vigilante: boolean; ficha: Partial<Record<Campo, string | number>> };
}
interface Vista {
  sede: string; nombre: string; config: Config; opciones: { campos: Campo[]; grupos: string[] }; equipos: Equipo[];
  claves: { id: string; nombre: string; prefijo: string; creadaPor: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }[];
  historial: { por: string; que: string; fecha: string }[];
  publicaGravix?: boolean; urlSede?: string | null;
}
type Borrador = Omit<Config, "updatedBy" | "updatedAt">;

const NOMBRE_GRUPO: Record<string, string> = { voltaje: "Voltajes", corriente: "Corrientes", frecuencia: "Frecuencia", potencia: "Potencia kW / kVA", demanda: "Demanda", factor_potencia: "Factor de potencia", thd: "THD", flicker: "Flicker", generador: "Motor del generador", armonicos: "Armónicos (solo v2)" };
const NOMBRE_CAMPO: Record<Campo, string> = { area: "area", building: "building", floor: "floor", group: "group", room: "room", fase_energy: "fase_energy", capacity: "capacity", code_inventory: "code_inventory" };
const TIPO: Record<Equipo["tipo"], string> = { pm: "PM2130", ion: "ION7400", gen: "Generador" };
const input = "min-h-[34px] w-full rounded-md border border-slate-700 bg-slate-950 px-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none";
const fecha = (s: string | null) => (s ? new Date(s).toLocaleString("es-GT", { dateStyle: "short", timeStyle: "short" }) : "nunca");

function aBorrador(c: Config): Borrador {
  const { updatedBy: _a, updatedAt: _b, ...resto } = c;
  return JSON.parse(JSON.stringify(resto));
}

/* ------------------------------------------------------------------ datos */
function useApiSede(base: string) {
  return useQuery({ queryKey: ["api-sede", base], queryFn: async () => (await apiClient.get<Vista>(base)).data, refetchInterval: 30_000 });
}

/** Ruta publica para afuera (la que se le da al otro sistema). */
function urlPublica(v: Vista, base: string) {
  const raiz = API_BASE_URL.replace(/\/v1\/?$/, "");
  if (base === "/sede/api") return `${raiz}/ebo/modbus-auto`;
  if (v.publicaGravix) return `${(v.urlSede ?? "http://[IP de la sede]:3010").replace(/\/$/, "")}/api/ebo/modbus-auto`;
  return `${raiz}/sedes/${encodeURIComponent(v.sede)}/ebo/modbus-auto`;
}

/* ================================================================ botón (Centro de mando) */
export function BotonApiSede({ sedeId, nombre }: { sedeId?: string; nombre: string }) {
  const [abierto, setAbierto] = useState(false);
  const base = sedeId ? `/red/sedes/${encodeURIComponent(sedeId)}/api` : "/sede/api";
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)} title="Publicar el JSON v1 o v2 de esta sede para un sistema de afuera" className="min-h-[34px] rounded-lg border border-sky-800 bg-sky-950/60 px-3 text-xs font-semibold text-sky-200 hover:bg-sky-900/60">API de la sede</button>
      {abierto && createPortal(
        <div className="cm-modal arriba" role="presentation" onClick={(e) => e.target === e.currentTarget && setAbierto(false)}>
          <div className="caja cm entrar flex max-h-[94vh] flex-col overflow-hidden" role="dialog" aria-modal="true" aria-label={`API de la sede · ${nombre}`} style={{ width: "min(1400px, 100%)" }}>
            <ApiSedePanel base={base} onCerrar={() => setAbierto(false)} />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/* ================================================================ panel */
export function ApiSedePanel({ base, onCerrar }: { base: string; onCerrar?: () => void }) {
  const qc = useQueryClient();
  const q = useApiSede(base);
  const [b, setB] = useState<Borrador | null>(null);
  const [fichaAbierta, setFichaAbierta] = useState<string | null>(null);
  const [nombreClave, setNombreClave] = useState("");
  const [claveNueva, setClaveNueva] = useState<{ nombre: string; clave: string } | null>(null);
  const [copiado, setCopiado] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onCerrar?.();
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onCerrar]);

  // El borrador arranca con lo guardado y se reinicia cuando otro guarda (si no hay cambios pendientes).
  const guardado = useMemo(() => (q.data ? aBorrador(q.data.config) : null), [q.data]);
  const pendientes = !!b && !!guardado && JSON.stringify(b) !== JSON.stringify(guardado);
  useEffect(() => {
    if (guardado && (!b || !pendientes)) setB(guardado);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guardado]);

  // La vista previa se pide 400 ms despues del ultimo cambio (no en cada tecla).
  const [bPrevia, setBPrevia] = useState<Borrador | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setBPrevia(b), 400);
    return () => clearTimeout(t);
  }, [b]);
  const previa = useQuery({
    queryKey: ["api-sede", base, "previa", bPrevia],
    enabled: !!bPrevia,
    placeholderData: keepPreviousData,
    queryFn: async () => (await apiClient.post<{ status: number; version: number; body: unknown }>(`${base}/vista-previa`, { borrador: bPrevia })).data,
  });

  const guardar = useMutation({
    mutationFn: async () => (await apiClient.put<Vista>(base, b)).data,
    onSuccess: (v) => { qc.setQueryData(["api-sede", base], v); setB(aBorrador(v.config)); setMsg("Guardado y publicado."); },
    onError: (e) => setMsg(extractErrorMessage(e)),
  });
  const crearClave = useMutation({
    mutationFn: async (nombre: string) => (await apiClient.post<{ nombre: string; clave: string }>(`${base}/claves`, { nombre })).data,
    onSuccess: (r) => { setClaveNueva({ nombre: r.nombre, clave: r.clave }); setNombreClave(""); void qc.invalidateQueries({ queryKey: ["api-sede", base] }); },
    onError: (e) => setMsg(extractErrorMessage(e)),
  });
  const revocar = useMutation({
    mutationFn: async (id: string) => (await apiClient.post(`${base}/claves/${encodeURIComponent(id)}/revocar`, {})).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["api-sede", base] }),
    onError: (e) => setMsg(extractErrorMessage(e)),
  });

  const copiar = (texto: string, que: string) => {
    void navigator.clipboard?.writeText(texto).then(() => { setCopiado(que); setTimeout(() => setCopiado(""), 1500); });
  };

  if (q.isLoading || !b) {
    return <div className="p-10 text-center text-sm text-slate-400">{q.isError ? <span className="text-rose-300">{extractErrorMessage(q.error)}</span> : "Cargando la API de la sede…"}</div>;
  }
  if (q.isError || !q.data) return <div className="p-10 text-center text-sm text-rose-300">{extractErrorMessage(q.error)}</div>;
  const v = q.data;
  const cambiar = (p: Partial<Borrador>) => { setMsg(""); setB({ ...b, ...p }); };
  const eqCfg = (id: string) => b.equipos[id] ?? {};
  const cambiarEq = (id: string, p: Partial<EquipoCfg>) => cambiar({ equipos: { ...b.equipos, [id]: { ...eqCfg(id), ...p } } });
  const toggle = (lista: string[], x: string) => (lista.includes(x) ? lista.filter((y) => y !== x) : [...lista, x]);
  const onDe = (e: Equipo) => eqCfg(e.id).on ?? e.on;
  const publicados = v.equipos.filter(onDe).length;
  const url = urlPublica(v, base);
  const json = previa.data ? (previa.data.status === 200 ? JSON.stringify(previa.data.body, null, 2) : `HTTP ${previa.data.status}\n${JSON.stringify(previa.data.body, null, 2)}`) : "";
  const ofl = b.incluirOffline === null ? "siasa" : b.incluirOffline ? "si" : "no";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* encabezado */}
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 px-5 py-4">
        <div className="min-w-0 flex-1">
          <strong className="block text-lg text-slate-50">API de la sede · {v.nombre}</strong>
          <span className="text-xs text-slate-400">Lo que leen los Agentes Go se entrega en JSON v1 o v2, igual que api-SIASA, para un sistema de afuera con su clave. {v.publicaGravix ? "La publica el Gravix de la sede." : base === "/sede/api" ? "La publica este Gravix de sede." : "La publica el Centro de mando."}</span>
        </div>
        {onCerrar && <button type="button" onClick={onCerrar} aria-label="Cerrar" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800">✕</button>}
      </div>

      {/* barra de control */}
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 bg-[#0a1222] px-5 py-3">
        <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: b.publicada ? "#22c55e" : "#ef4444", boxShadow: b.publicada ? "0 0 10px #22c55e" : "none" }} aria-hidden="true" />
        <div className="min-w-[220px] flex-1 text-sm">
          <div className="font-semibold text-slate-100">{b.publicada ? "API publicada · responde con clave" : "API pausada · responde 503"}</div>
          <div className="text-xs text-slate-400">Formato activo: <b className={b.version === 1 ? "text-sky-300" : "text-violet-300"}>v{b.version}</b> · {publicados} de {v.equipos.length} equipos · {v.config.updatedBy ? `último cambio: ${v.config.updatedBy}, ${fecha(v.config.updatedAt)}` : "sin cambios guardados (valores de fábrica: v1)"}</div>
        </div>
        <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-sm text-slate-200"><input type="checkbox" className="h-[18px] w-[18px] accent-sky-500" checked={b.publicada} onChange={() => cambiar({ publicada: !b.publicada })} />API publicada</label>
        {pendientes && <span className="rounded-full border border-amber-700 bg-amber-950 px-2.5 py-1 text-xs font-semibold text-amber-300">Cambios sin guardar</span>}
        {msg && <span className="text-xs text-slate-300" role="status">{msg}</span>}
        <button type="button" disabled={!pendientes} onClick={() => guardado && setB(guardado)} className="min-h-[40px] rounded-lg border border-slate-700 px-3.5 text-sm font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40">Descartar</button>
        <button type="button" disabled={!pendientes || guardar.isPending} onClick={() => guardar.mutate()} className="min-h-[40px] rounded-lg bg-sky-600 px-4 text-sm font-bold text-white hover:bg-sky-500 disabled:opacity-40">{guardar.isPending ? "Guardando…" : "Guardar y publicar"}</button>
      </div>

      <div className="flex min-h-0 flex-1 flex-wrap items-start gap-4 overflow-y-auto p-5">
        {/* ============ izquierda: configuracion */}
        <div className="flex min-w-0 flex-[999_1_620px] flex-col gap-4">
          {/* 1. formato */}
          <section className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            <h3 className="text-sm font-bold text-slate-100"><span className="mr-2 text-sky-400">1</span>Formato de respuesta</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[1, 2].map((n) => {
                const on = b.version === n;
                return (
                  <button key={n} type="button" aria-pressed={on} onClick={() => cambiar({ version: n })} className="flex flex-col gap-2 rounded-xl border-2 p-3.5 text-left" style={{ borderColor: on ? (n === 1 ? "#38bdf8" : "#a78bfa") : "#1e293b", background: on ? "#0b1a30" : "#020617" }}>
                    <span className="flex items-center justify-between gap-2"><span className="text-lg font-bold text-slate-50">JSON v{n}</span>{n === 1 && <span className="rounded-full bg-sky-300 px-2 py-0.5 text-[11px] font-bold text-slate-950">Predeterminado</span>}</span>
                    <span className="text-xs leading-relaxed text-slate-400">{n === 1
                      ? "device_id pm_2130_N / ion_7400_N · el ION separa comercial y generador según la transferencia · sin generadores · entrega los equipos fuera de línea."
                      : "device_id = número de serie · «MEDIDOR / ANALIZADOR DE ENERGIA N» · armónicos en metrics_harmonic · vigilantes y generadores como equipos · solo los equipos en línea."}</span>
                  </button>
                );
              })}
            </div>
            <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 text-sm text-slate-200"><input type="checkbox" className="h-[18px] w-[18px] accent-sky-500" checked={b.permitirParam} onChange={() => cambiar({ permitirParam: !b.permitirParam })} />Permitir que el otro sistema pida <code className="text-sky-300">?version=1</code> o <code className="text-sky-300">?version=2</code></label>
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-200">
              <span>Equipos fuera de línea:</span>
              {([["siasa", "Como api-SIASA (v1 sí, v2 no)"], ["si", "Siempre"], ["no", "Nunca"]] as const).map(([k, t]) => (
                <button key={k} type="button" aria-pressed={ofl === k} onClick={() => cambiar({ incluirOffline: k === "siasa" ? null : k === "si" })} className={`min-h-[34px] rounded-full border px-3 text-xs font-semibold ${ofl === k ? "border-sky-600 bg-sky-950 text-sky-200" : "border-slate-700 text-slate-400 hover:text-slate-200"}`}>{t}</button>
              ))}
            </div>
            <label className="flex min-h-[38px] cursor-pointer flex-wrap items-center gap-2.5 text-sm text-slate-200">
              <input type="checkbox" className="h-[18px] w-[18px] accent-sky-500" checked={b.responder503} onChange={() => cambiar({ responder503: !b.responder503 })} />
              Responder 503 si el dato tiene más de
              <input type="number" min={15} max={86400} value={b.edadMaxS} onChange={(e) => cambiar({ edadMaxS: Math.max(15, Number(e.target.value) || 120) })} onClick={(e) => e.stopPropagation()} aria-label="Segundos" className="h-[32px] w-20 rounded-md border border-slate-700 bg-slate-950 px-2 text-sm" /> s <span className="text-xs text-slate-500">(no entregar datos viejos)</span>
            </label>
          </section>

          {/* 2. equipos */}
          <section className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-100"><span className="mr-2 text-sky-400">2</span>Equipos que se publican</h3>
              <span className="text-xs text-slate-400">{publicados} de {v.equipos.length} marcados · vacío = valor de api-SIASA</span>
            </div>
            <p className="text-xs text-slate-400">Lo que en api-SIASA está escrito en el código de cada sede (serie, nombre v2, código HES, vigilante) aquí se llena por equipo. Si un medidor aparece dos veces (directo y por EBO) se publica el directo.</p>
            {!v.equipos.length ? (
              <p className="rounded-lg border border-dashed border-slate-700 p-5 text-center text-sm text-slate-400">Esta sede no tiene medidores de energía (PM2130, ION7400 o generador) leídos por sus Agentes Go.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-800">
                <table className="w-full min-w-[980px] border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#0b1426] text-left text-[11px] uppercase tracking-wider text-slate-400">
                      <th className="w-10 px-3 py-2.5"><span className="sr-only">Publicar</span></th>
                      <th className="px-2 py-2.5">Equipo</th>
                      <th className="w-[140px] px-2 py-2.5">v1 · device_id</th>
                      <th className="w-[150px] px-2 py-2.5">v2 · serie</th>
                      <th className="w-[200px] px-2 py-2.5">v2 · nombre</th>
                      <th className="w-[92px] px-2 py-2.5">Código</th>
                      <th className="w-[80px] px-2 py-2.5">Vigilante</th>
                      <th className="w-[70px] px-2 py-2.5">Ficha</th>
                    </tr>
                  </thead>
                  <tbody>
                    {v.equipos.map((e) => {
                      const c = eqCfg(e.id);
                      const on = onDe(e);
                      const abierta = fichaAbierta === e.id;
                      return (
                        <FilaEquipo key={e.id} e={e} c={c} on={on} abierta={abierta} campos={v.opciones.campos}
                          onCambio={(p) => cambiarEq(e.id, p)} onFicha={() => setFichaAbierta(abierta ? null : e.id)} />
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 3. campos y metricas */}
          <section className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            <h3 className="text-sm font-bold text-slate-100"><span className="mr-2 text-sky-400">3</span>Qué lleva cada equipo</h3>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Campos de la ficha</span>
            <div className="flex flex-wrap gap-2">
              {v.opciones.campos.map((k) => <Chip key={k} on={b.campos.includes(k)} mono onClick={() => cambiar({ campos: toggle(b.campos, k) })}>{NOMBRE_CAMPO[k]}</Chip>)}
            </div>
            <span className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Métricas</span>
            <div className="flex flex-wrap gap-2">
              {v.opciones.grupos.map((k) => <Chip key={k} on={b.grupos.includes(k)} onClick={() => cambiar({ grupos: toggle(b.grupos, k) })}>{NOMBRE_GRUPO[k] ?? k}</Chip>)}
            </div>
          </section>

          {/* 4. claves */}
          <section className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            <h3 className="text-sm font-bold text-slate-100"><span className="mr-2 text-sky-400">4</span>Claves de acceso (x-api-key)</h3>
            <p className="text-xs text-slate-400">Una clave por sistema de afuera. Solo sirve para esta sede y solo lee. La clave completa se muestra una sola vez.</p>
            <form className="flex flex-wrap gap-2" onSubmit={(ev) => { ev.preventDefault(); if (nombreClave.trim()) crearClave.mutate(nombreClave.trim()); }}>
              <label className="sr-only" htmlFor="api-sede-clave">Para qué sistema es la clave</label>
              <input id="api-sede-clave" value={nombreClave} onChange={(e) => setNombreClave(e.target.value)} maxLength={60} placeholder="Para qué sistema (ej. Monitoreo central)" className="min-h-[40px] min-w-[220px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-600 focus:outline-none" />
              <button type="submit" disabled={!nombreClave.trim() || crearClave.isPending} className="min-h-[40px] rounded-lg border border-sky-700 bg-sky-950 px-3.5 text-sm font-semibold text-sky-200 hover:bg-sky-900 disabled:opacity-40">+ Nueva clave</button>
            </form>
            {claveNueva && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-emerald-800 bg-emerald-950/60 p-3">
                <span className="text-xs font-bold text-emerald-300">Clave de «{claveNueva.nombre}»: cópiela ahora, no se vuelve a mostrar</span>
                <div className="flex flex-wrap items-center gap-2"><code className="min-w-0 flex-1 break-all font-mono text-[13px] text-emerald-100">{claveNueva.clave}</code>
                  <button type="button" onClick={() => copiar(claveNueva.clave, "clave")} className="min-h-[34px] rounded-md border border-emerald-700 px-3 text-xs font-semibold text-emerald-200">{copiado === "clave" ? "Copiada" : "Copiar"}</button>
                  <button type="button" onClick={() => setClaveNueva(null)} className="min-h-[34px] rounded-md px-2 text-xs text-emerald-300">Listo</button></div>
              </div>
            )}
            {!v.claves.length ? <p className="rounded-lg border border-dashed border-slate-700 p-4 text-center text-sm text-slate-400">Sin claves todavía. Sin una clave nadie de afuera puede consultar la API.</p> : v.claves.map((k) => (
              <div key={k.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 px-3 py-2.5">
                <div className="min-w-[200px] flex-1"><div className="font-semibold text-slate-100">{k.nombre}</div><div className="font-mono text-xs text-slate-400">{k.prefijo}… · creada {fecha(k.createdAt)} por {k.creadaPor} · último uso: {fecha(k.lastUsedAt)}</div></div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${k.revokedAt ? "bg-rose-950 text-rose-300" : "bg-emerald-950 text-emerald-300"}`}>{k.revokedAt ? `Revocada ${fecha(k.revokedAt)}` : "Activa"}</span>
                {!k.revokedAt && <button type="button" disabled={revocar.isPending} onClick={() => { if (window.confirm(`¿Revocar la clave «${k.nombre}»? El sistema que la usa deja de recibir datos.`)) revocar.mutate(k.id); }} className="min-h-[34px] rounded-lg border border-rose-900 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-950/40">Revocar</button>}
              </div>
            ))}
          </section>
        </div>

        {/* ============ derecha: endpoint, vista previa, historial */}
        <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-4">
          <section className="flex flex-col gap-2.5 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            <h3 className="text-sm font-bold text-slate-100">Endpoint para afuera</h3>
            {[`GET ${url}`, `GET ${url}-v2`, `GET ${url}/health`].map((t) => (
              <div key={t} className="break-all rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200"><span className="font-bold text-emerald-400">GET</span>{t.slice(3)}</div>
            ))}
            <div className="flex items-start gap-2">
              <code className="min-w-0 flex-1 break-all rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-400">curl -H "x-api-key: &lt;clave&gt;" {url}</code>
              <button type="button" onClick={() => copiar(`curl -H "x-api-key: <clave>" ${url}`, "curl")} className="min-h-[34px] shrink-0 rounded-md border border-slate-700 px-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800">{copiado === "curl" ? "Copiado" : "Copiar"}</button>
            </div>
            <p className="text-xs text-slate-400">{v.publicaGravix || base === "/sede/api" ? "La sede responde aunque se caiga el enlace con el centro. El otro sistema solo cambia la IP y la clave, igual que con api-SIASA." : "Mismas rutas y mensajes que api-SIASA: 401 sin clave, 403 clave inválida."}</p>
          </section>

          <section className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-100">Vista previa · <span className={b.version === 1 ? "text-sky-300" : "text-violet-300"}>v{b.version}</span>{pendientes && <span className="ml-2 text-xs font-normal text-amber-300">(con los cambios sin guardar)</span>}</h3>
              <button type="button" disabled={!json} onClick={() => copiar(json, "json")} className="min-h-[34px] rounded-md border border-slate-700 px-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40">{copiado === "json" ? "Copiado" : "Copiar JSON"}</button>
            </div>
            {previa.isError ? <p className="text-sm text-rose-300">{extractErrorMessage(previa.error)}</p> : (
              <pre className="max-h-[640px] min-h-[200px] overflow-auto rounded-lg border border-slate-800 bg-[#03070f] p-3.5 font-mono text-[12px] leading-relaxed text-sky-100">{json || "Cargando…"}</pre>
            )}
            <span className="text-[11px] text-slate-500">Datos reales de la última lectura de cada equipo.</span>
          </section>

          <section className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            <h3 className="text-sm font-bold text-slate-100">Historial de cambios</h3>
            {!v.historial.length ? <p className="text-sm text-slate-400">Todavía no hay cambios guardados. Cada «Guardar y publicar» queda aquí con quién, cuándo y qué cambió.</p> : (
              <ul className="flex max-h-[260px] flex-col gap-2 overflow-y-auto">
                {v.historial.map((h, i) => (
                  <li key={i} className="border-l-2 border-slate-700 pl-2.5 text-[13px]"><span className="font-mono text-xs text-slate-500">{fecha(h.fecha)}</span> · <b className="text-slate-200">{h.por}</b> · <span className="text-slate-300">{h.que}</span></li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function Chip({ on, mono, onClick, children }: { on: boolean; mono?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`min-h-[34px] rounded-full border px-3 text-[13px] font-semibold ${mono ? "font-mono" : ""} ${on ? "border-sky-700 bg-sky-950 text-sky-200" : "border-dashed border-slate-700 text-slate-500 line-through"}`}>
      {on ? "✓ " : "+ "}{children}
    </button>
  );
}

function FilaEquipo({ e, c, on, abierta, campos, onCambio, onFicha }: {
  e: Equipo; c: EquipoCfg; on: boolean; abierta: boolean; campos: Campo[];
  onCambio: (p: Partial<EquipoCfg>) => void; onFicha: () => void;
}) {
  const vig = c.vigilante ?? e.valor.vigilante;
  return (
    <>
      <tr className="border-t border-slate-800" style={{ opacity: on ? 1 : 0.5 }}>
        <td className="px-3 py-2"><input type="checkbox" className="h-[18px] w-[18px] accent-sky-500" checked={on} onChange={() => onCambio({ on: !on })} aria-label={`Publicar ${e.nombre}`} /></td>
        <td className="px-2 py-2">
          <div className="flex items-center gap-2"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: e.online ? "#22c55e" : "#ef4444" }} aria-hidden="true" /><span className="font-semibold text-slate-100">{e.nombre}</span></div>
          <div className="pl-4 text-[11px] text-slate-400">{TIPO[e.tipo]} · {e.host || "—"} · {e.online ? "en línea" : "fuera de línea"}{e.via ? ` · ${e.via}` : ""} · {e.agente}</div>
        </td>
        <td className="px-2 py-1.5">{e.tipo === "gen" ? <span className="text-xs text-slate-500">no va en v1</span> : <input className={input} value={c.idV1 ?? ""} placeholder={e.porOmision.idV1} onChange={(ev) => onCambio({ idV1: ev.target.value })} aria-label={`device_id v1 de ${e.nombre}`} />}</td>
        <td className="px-2 py-1.5"><input className={input} value={c.serie ?? ""} placeholder={e.porOmision.serie} onChange={(ev) => onCambio({ serie: ev.target.value })} aria-label={`Serie v2 de ${e.nombre}`} /></td>
        <td className="px-2 py-1.5"><input className={input} value={c.nombreV2 ?? ""} placeholder={e.porOmision.nombreV2} onChange={(ev) => onCambio({ nombreV2: ev.target.value })} aria-label={`Nombre v2 de ${e.nombre}`} /></td>
        <td className="px-2 py-1.5"><input className={input} value={c.code ?? ""} placeholder={e.valor.code || "—"} onChange={(ev) => onCambio({ code: ev.target.value })} aria-label={`Código de ${e.nombre}`} /></td>
        <td className="px-2 py-2">{e.tipo === "ion" ? (
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-300" title={e.tieneSenales ? "Publica vigilante_analizador-N con el estado comercial / generador" : "Este ION no trae las señales del vigilante"}><input type="checkbox" className="h-[18px] w-[18px] accent-sky-500" checked={vig} onChange={() => onCambio({ vigilante: !vig })} />GRV8</label>
        ) : <span className="text-xs text-slate-600">—</span>}</td>
        <td className="px-2 py-2"><button type="button" aria-expanded={abierta} onClick={onFicha} className="min-h-[32px] rounded-md border border-slate-700 px-2 text-xs font-semibold text-slate-300 hover:bg-slate-800">{abierta ? "Cerrar" : "Ficha"}</button></td>
      </tr>
      {abierta && (
        <tr className="bg-slate-950/60">
          <td />
          <td colSpan={7} className="px-2 pb-3 pt-1">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {campos.map((k) => (
                <label key={k} className="flex flex-col gap-1 text-[11px] text-slate-400">
                  <span className="font-mono">{k}</span>
                  <input className={input} value={c.ficha?.[k] ?? ""} placeholder={e.porOmision.ficha[k] !== undefined ? String(e.porOmision.ficha[k]) : "(vacío)"} onChange={(ev) => onCambio({ ficha: { ...(c.ficha ?? {}), [k]: ev.target.value } })} />
                </label>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">En gris lo que ya trae el equipo de su configuración. Lo que escriba aquí solo cambia la respuesta de esta API.</p>
          </td>
        </tr>
      )}
    </>
  );
}
