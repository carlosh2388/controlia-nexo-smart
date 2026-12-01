import type { ReactNode } from "react";
import type { Area } from "../../api/areas";
import { resolveAreaImageSrc } from "../../api/areas";
import { isAgentReadOnly, useDeviceHistory } from "../../api/devices";
import AgentReadOnlyBadge from "../AgentReadOnlyBadge";
import { SensorReadingPanel } from "../SensorReadingCard";
import { BulbIcon, BuildingIcon, ClimateIcon, GaugeIcon } from "../icons";
import { ambienteDe, CO2_ALTO, equiposDe, fmt, privacidadActiva, tipoDe, type Equipo } from "./clasificar";
import { TECLADO } from "./CuartoInterior";

function protocolo(d: Equipo) {
  const p: Record<string, string> = { http: "Home Assistant", mqtt: "MQTT", lorawan: "LoRaWAN", bacnet: "BACnet", ewelink: "eWeLink", modbus: "Modbus" };
  return p[d.protocol] ?? d.protocol;
}

/** Linea de las ultimas 24 h del sensor (CO2 si lo mide, si no temperatura). */
function Tendencia24h({ device }: { device: Equipo }) {
  const { data } = useDeviceHistory(device.id, "24h", { refetchIntervalMs: 120_000 });
  const pts = data?.points ?? [];
  const metrica = pts.some((p) => typeof p.co2 === "number") ? "co2" : pts.some((p) => typeof p.temperature === "number") ? "temperature" : null;
  if (!metrica) return null;
  const vals = pts.map((p) => p[metrica]).filter((v): v is number => typeof v === "number");
  if (vals.length < 2) return null;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const rng = hi - lo || 1;
  const linea = vals.map((v, i) => `${((i * 300) / (vals.length - 1)).toFixed(1)},${(66 - ((v - lo) / rng) * 60).toFixed(1)}`).join(" ");
  const limite = metrica === "co2" && CO2_ALTO <= hi && CO2_ALTO >= lo ? 66 - ((CO2_ALTO - lo) / rng) * 60 : null;
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-slate-400">
        <span>{metrica === "co2" ? "CO₂" : "Temperatura"} · últimas 24 h</span>
        <span>
          {metrica === "co2" ? `${Math.round(lo)}–${Math.round(hi)} ppm` : `${fmt(lo)}–${fmt(hi)} °C`}
        </span>
      </div>
      <svg viewBox="0 0 300 70" preserveAspectRatio="none" className="h-[70px] w-full" role="img" aria-label="Tendencia de las últimas 24 horas">
        {limite !== null && <line x1="0" y1={limite} x2="300" y2={limite} stroke="rgba(255,93,93,.6)" strokeDasharray="4 4" />}
        <polyline points={`0,70 ${linea} 300,70`} fill="rgba(167,139,250,.18)" stroke="none" />
        <polyline points={linea} fill="none" stroke="#a78bfa" strokeWidth="2" />
      </svg>
    </div>
  );
}

function Encabezado({ color, icono, kicker, titulo }: { color: string; icono: ReactNode; kicker: string; titulo: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border" style={{ color, background: `${color}22`, borderColor: `${color}55` }}>
        {icono}
      </div>
      <div className="min-w-0">
        <div className="text-xs text-slate-400">{kicker}</div>
        <h2 className="truncate text-xl font-semibold text-slate-50">{titulo}</h2>
      </div>
    </div>
  );
}

function BotonGrande({ on, color, label, onClick, disabled }: { on: boolean; color: string; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-[140px] flex-col items-center justify-center gap-2 rounded-2xl border text-[15px] font-bold transition-all disabled:opacity-50"
      style={{
        borderColor: on ? color : "rgba(255,255,255,.14)",
        background: on ? `${color}26` : "rgba(255,255,255,.03)",
        color: on ? color : "#9fb0c8",
        boxShadow: on ? `0 0 40px ${color}40` : "none",
      }}
    >
      <svg aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M18.4 6.6a9 9 0 1 1-12.8 0" />
        <path d="M12 2v10" />
      </svg>
      {label}
    </button>
  );
}

export default function PanelEquipo({
  area,
  seleccion,
  encendido,
  comandar,
  onSelect,
  onOpenClimate,
  dentro,
}: {
  area: Area | null;
  seleccion: string | null;
  encendido: (d: Equipo) => boolean;
  comandar: (d: Equipo, on: boolean) => void;
  onSelect: (id: string | null) => void;
  onOpenClimate: (deviceId: string) => void;
  dentro: boolean;
}) {
  if (!area) {
    return (
      <div className="flex flex-col gap-3 p-5 text-slate-300">
        <Encabezado color="#7cc4ff" icono={<BuildingIcon className="h-6 w-6" />} kicker="Vista del edificio" titulo="Elige un área" />
        <p className="text-sm leading-relaxed text-slate-400">Toca un área del plano para levantarla en 3D y después entra para ver y controlar sus equipos.</p>
      </div>
    );
  }

  const eq = equiposDe(area);
  const amb = ambienteDe(area);
  const dev = seleccion && seleccion !== TECLADO ? area.devices.find((d) => d.id === seleccion) ?? null : null;
  const toggle = (d: Equipo) => comandar(d, !encendido(d));

  let cuerpo: ReactNode;
  if (seleccion === TECLADO) {
    const teclas = [...eq.luces, ...eq.privacidad];
    cuerpo = (
      <>
        <Encabezado color="#c4b5fd" icono={<BulbIcon className="h-6 w-6" />} kicker="Botonera de interruptores" titulo={`Interruptores ${area.name}`} />
        <div className="grid grid-cols-2 gap-2">
          {teclas.map((d) => {
            const esPriv = tipoDe(d) === "privacidad";
            // En la tecla de privacidad, "activa" = vidrio opaco (el switch de Home Assistant apagado).
            const on = esPriv ? privacidadActiva(d, encendido) : encendido(d);
            const ro = isAgentReadOnly(d);
            return (
              <button
                key={d.id}
                type="button"
                aria-pressed={on}
                disabled={ro}
                onClick={() => toggle(d)}
                title={ro ? "Solo lectura: lo descubrió un Agente_Go sin canal de control" : undefined}
                className="flex min-h-[64px] items-center gap-2 rounded-2xl border px-3 text-left text-[13px] font-semibold shadow-[inset_0_-3px_0_rgba(0,0,0,.25)] transition-all disabled:opacity-60"
                style={{
                  borderColor: on ? "rgba(245,181,68,.6)" : "rgba(255,255,255,.12)",
                  background: on ? "linear-gradient(180deg, rgba(245,181,68,.22), rgba(245,181,68,.08))" : "rgba(255,255,255,.03)",
                  color: on ? "#ffe2a8" : "#b9c7da",
                }}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: on ? "#f59e0b" : "#475569", boxShadow: on ? "0 0 10px #f59e0b" : "none" }} />
                <span>
                  {d.name}
                  {esPriv && <span className="block text-[11px] font-normal opacity-80">{on ? "Vidrio opaco" : "Vidrio transparente"}</span>}
                </span>
              </button>
            );
          })}
        </div>
        {eq.luces.length > 1 && (
          <button
            type="button"
            onClick={() => {
              const todas = eq.luces.filter((l) => !isAgentReadOnly(l));
              const prender = !todas.every(encendido);
              todas.filter((l) => encendido(l) !== prender).forEach((l) => comandar(l, prender));
            }}
            className="min-h-[48px] rounded-2xl bg-sky-600 font-semibold text-white hover:bg-sky-500"
          >
            {eq.luces.every(encendido) ? "Apagar todas las luces" : "Encender todas las luces"}
          </button>
        )}
      </>
    );
  } else if (dev) {
    const t = tipoDe(dev);
    const on = encendido(dev);
    const ro = isAgentReadOnly(dev);
    const chip = (
      <div className="flex flex-wrap gap-1.5">
        <span className="rounded-full bg-sky-500/15 px-2.5 py-1 text-xs font-semibold text-sky-200">{protocolo(dev)}</span>
        {dev.metadata?.agent && <span className="rounded-full bg-indigo-500/15 px-2.5 py-1 text-xs font-semibold text-indigo-200">Agente Go</span>}
        {dev.state?.updatedAt && (
          <span className="rounded-full bg-white/5 px-2.5 py-1 text-xs text-slate-300">Leído {new Date(dev.state.updatedAt).toLocaleTimeString()}</span>
        )}
      </div>
    );
    if (t === "luz" || t === "privacidad") {
      const color = t === "luz" ? "#f5b544" : "#7cc4ff";
      // Privacidad: "on" en pantalla = vidrio opaco (switch de Home Assistant apagado, ver privacidadActiva).
      const activo = t === "privacidad" ? privacidadActiva(dev, encendido) : on;
      cuerpo = (
        <>
          <Encabezado color={color} icono={<BulbIcon className="h-6 w-6" />} kicker={t === "luz" ? "Luz" : "Vidrio de privacidad"} titulo={dev.name} />
          {chip}
          {t === "privacidad" && (
            <div
              className="flex items-center gap-3 rounded-2xl border p-3 text-sm font-semibold transition-colors"
              style={activo ? { background: "rgba(238,243,248,.92)", color: "#0f172a", borderColor: "#fff" } : { background: "rgba(124,196,255,.06)", color: "#cfe3ff", borderColor: "rgba(124,196,255,.3)" }}
            >
              <span className="h-8 w-12 shrink-0 rounded-md border" style={activo ? { background: "linear-gradient(180deg,#f2f6fa,#dce5ee)", borderColor: "#cbd5e1" } : { background: "rgba(170,210,245,.08)", borderColor: "rgba(170,210,245,.5)" }} />
              {activo ? "Privacidad activada: vidrio opaco" : "Privacidad desactivada: vidrio transparente"}
            </div>
          )}
          {ro ? (
            <div className="flex items-center justify-between rounded-2xl border border-white/10 p-4">
              <span className="text-sm text-slate-300">{t === "privacidad" ? (activo ? "Opaco" : "Transparente") : on ? "Encendido" : "Apagado"}</span>
              <AgentReadOnlyBadge isOn={on} />
            </div>
          ) : (
            <BotonGrande
              on={activo}
              color={color}
              onClick={() => toggle(dev)}
              label={t === "luz" ? (on ? "Apagar" : "Encender") : activo ? "Desactivar privacidad (transparente)" : "Activar privacidad (opaco)"}
            />
          )}
        </>
      );
    } else if (t === "aire") {
      const r = dev.state?.readings;
      cuerpo = (
        <>
          <Encabezado color="#22c3ee" icono={<ClimateIcon className="h-6 w-6" />} kicker="Aire acondicionado" titulo={dev.name} />
          {chip}
          <div className="flex items-center justify-center">
            <div
              className="flex h-[150px] w-[150px] flex-col items-center justify-center rounded-full border-[3px]"
              style={{
                borderColor: on ? "#22c3ee" : "rgba(255,255,255,.14)",
                background: "radial-gradient(circle, rgba(34,195,238,.18), rgba(34,195,238,.02) 70%)",
                boxShadow: on ? "0 0 40px rgba(34,195,238,.35)" : "none",
              }}
            >
              <div className="text-[11px] text-slate-400">Consigna</div>
              <div className="text-4xl font-semibold leading-none text-slate-50">{typeof r?.setRoomTemp === "number" ? `${r.setRoomTemp}°` : "—"}</div>
              <div className="mt-1 text-xs text-slate-400">Ahora {typeof r?.roomTemp === "number" ? `${fmt(r.roomTemp)} °C` : "—"}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-xl bg-white/5 p-2.5"><div className="text-[11px] text-slate-400">Estado</div><div className="font-semibold">{on ? "Encendido" : dev.state?.state ?? "Sin lectura"}</div></div>
            <div className="rounded-xl bg-white/5 p-2.5"><div className="text-[11px] text-slate-400">Modo</div><div className="font-semibold">{typeof r?.mode === "string" ? r.mode : "—"}</div></div>
            <div className="rounded-xl bg-white/5 p-2.5"><div className="text-[11px] text-slate-400">Ventilador</div><div className="font-semibold">{typeof r?.fanSpeed === "string" ? r.fanSpeed : "—"}</div></div>
            <div className="rounded-xl bg-white/5 p-2.5"><div className="text-[11px] text-slate-400">Rango</div><div className="font-semibold">{typeof r?.tempRangeLow === "number" ? `${r.tempRangeLow}–${r.tempRangeHigh}°` : "—"}</div></div>
          </div>
          {dev.kind === "climate" ? (
            <button type="button" onClick={() => onOpenClimate(dev.id)} className="min-h-[48px] rounded-2xl bg-sky-600 font-semibold text-white hover:bg-sky-500">
              Abrir control del aire
            </button>
          ) : ro ? (
            <AgentReadOnlyBadge isOn={on} />
          ) : (
            <BotonGrande on={on} color="#22c3ee" onClick={() => toggle(dev)} label={on ? "Apagar aire" : "Encender aire"} />
          )}
        </>
      );
    } else {
      cuerpo = (
        <>
          <Encabezado color="#34d399" icono={<GaugeIcon className="h-6 w-6" />} kicker="Sensor" titulo={dev.name} />
          {chip}
          <Tendencia24h device={dev} />
          <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-3">
            <SensorReadingPanel readings={dev.state?.readings ?? null} updatedAt={dev.state?.updatedAt} deviceId={dev.id} deviceName={dev.name} />
          </div>
        </>
      );
    }
  } else {
    const lista = [...eq.luces, ...eq.privacidad, ...eq.aires, ...eq.sensores];
    const alto = amb.co2 !== undefined && amb.co2 >= CO2_ALTO;
    cuerpo = (
      <>
        <div className="-mx-5 -mt-5 relative h-40 overflow-hidden rounded-t-3xl bg-gradient-to-br from-[#12243f] to-[#0a1322]">
          {area.imageFile && <img src={resolveAreaImageSrc(area.imageFile)} alt={`Foto del área ${area.name}`} className="h-full w-full object-cover" />}
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[#070d18]" />
          <div className="absolute bottom-3 left-5 right-5">
            <div className="text-xs text-slate-300">Área</div>
            <h2 className="text-2xl font-semibold text-slate-50">{area.name}</h2>
          </div>
        </div>
        {alto && (
          <div role="alert" className="rounded-xl border border-red-400/50 bg-red-500/10 px-3 py-2.5 text-sm font-semibold text-red-200">
            CO₂ alto: {Math.round(amb.co2!)} ppm
          </div>
        )}
        <div className="grid grid-cols-3 gap-2">
          {[
            { l: "Temperatura", v: amb.temp !== undefined ? `${fmt(amb.temp)} °C` : "—" },
            { l: "Humedad", v: amb.hum !== undefined ? `${Math.round(amb.hum)} %` : "—" },
            { l: "CO₂", v: amb.co2 !== undefined ? `${Math.round(amb.co2)}` : "—" },
          ].map((m) => (
            <div key={m.l} className="rounded-xl border border-white/5 bg-white/5 p-2.5">
              <div className="text-[11px] text-slate-400">{m.l}</div>
              <div className="text-lg font-semibold text-slate-50">{m.v}</div>
            </div>
          ))}
        </div>
        <p className="text-[13px] text-slate-400">
          {dentro ? "Toca un equipo en la escena o en la lista." : "Entra al área para verla en 3D, o elige un equipo de la lista."}
        </p>
        <div className="flex flex-col gap-1.5">
          {lista.length === 0 && <p className="text-sm text-slate-500">Aún sin dispositivos conectados a esta área.</p>}
          {lista.map((d) => {
            const t = tipoDe(d);
            const on = encendido(d);
            const r = d.state?.readings;
            const estado =
              t === "sensor"
                ? typeof r?.co2 === "number" ? `${Math.round(r.co2)} ppm` : typeof r?.temperature === "number" ? `${fmt(r.temperature)} °C` : "sin datos"
                : t === "aire"
                  ? on ? (typeof r?.setRoomTemp === "number" ? `${r.setRoomTemp} °C` : "encendido") : "apagado"
                  : t === "privacidad"
                    ? privacidadActiva(d, encendido) ? "opaco" : "transparente"
                    : on ? "encendida" : "apagada";
            const color =
              t === "sensor" ? "#34d399" : t === "aire" ? (on ? "#22c3ee" : "#56637a") : t === "privacidad" ? (privacidadActiva(d, encendido) ? "#e2e8f0" : "#7cc4ff") : on ? "#f5b544" : "#56637a";
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => onSelect(d.id)}
                className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-white/10 bg-white/[.03] px-3 text-left text-[13px] text-slate-100 hover:bg-white/[.07]"
              >
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                <span className="shrink-0 text-slate-400">{estado}</span>
              </button>
            );
          })}
        </div>
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-5">
      {cuerpo}
      {seleccion && (
        <button type="button" onClick={() => onSelect(null)} className="mt-auto min-h-[44px] rounded-xl border border-white/15 font-semibold text-slate-100 hover:bg-white/5">
          Ver todos los equipos del área
        </button>
      )}
    </div>
  );
}
