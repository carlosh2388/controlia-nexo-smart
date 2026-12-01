import { CSSProperties, PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { GENERAL_IMAGE_HEIGHT as IH, GENERAL_IMAGE_WIDTH as IW, type Area } from "../../api/areas";
import { useSendDeviceCommand } from "../../api/devices";
import { extractErrorMessage } from "../../api/errors";
import { ambienteDe, CO2_ALTO, equiposDe, fmt, privacidadActiva, type Equipo } from "./clasificar";
import CuartoInterior from "./CuartoInterior";
import PanelEquipo from "./PanelEquipo";
import { HORA_DIA, HORA_NOCHE, useDiaNoche, type ModoLuz } from "./useDiaNoche";

type Fase = "plano" | "relieve" | "interior";
type ModoColor = "estado" | "temp" | "co2";
type Rgb = [number, number, number];

const AMBAR: Rgb = [245, 181, 68];
const ROJO: Rgb = [255, 93, 93];
const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const colTemp = (t: number): Rgb => (t < 21 ? [59, 110, 246] : t < 23 ? [34, 195, 238] : t < 25 ? [52, 211, 153] : t < 27 ? [251, 146, 60] : ROJO);
const colCo2 = (c: number): Rgb => (c < 800 ? [52, 211, 153] : c < 1000 ? [250, 204, 21] : c < CO2_ALTO ? [251, 146, 60] : ROJO);

const pts = (p: [number, number][]) => p.map(([x, y]) => `${x},${y}`).join(" ");
const centro = (p: [number, number][]): [number, number] => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
const clip = (p: [number, number][]) => `polygon(${p.map(([x, y]) => `${((x / IW) * 100).toFixed(2)}% ${((y / IH) * 100).toFixed(2)}%`).join(", ")})`;

interface Aviso {
  texto: string;
  tipo: "enviando" | "ok" | "error";
}

export default function Edificio3D({
  areas,
  imagen,
  onOpenClimate,
}: {
  areas: Area[];
  imagen: string;
  onOpenClimate: (deviceId: string) => void;
}) {
  const { modo: modoLuz, setModo: setModoLuz, noche, nocheAuto } = useDiaNoche();
  const [fase, setFase] = useState<Fase>("plano");
  const [areaId, setAreaId] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [modo, setModo] = useState<ModoColor>("estado");
  const [capas, setCapas] = useState({ luces: true, aires: true, sensores: true });
  const [etiquetas, setEtiquetas] = useState(true);
  const [optimista, setOptimista] = useState<Record<string, boolean>>({});
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const avisoT = useRef<ReturnType<typeof setTimeout>>();
  const inclinacion = useRef<HTMLDivElement>(null);
  const send = useSendDeviceCommand();
  const qc = useQueryClient();

  const area = areas.find((a) => a.id === areaId) ?? null;
  const conPlano = areas.filter((a) => a.points && a.points.length >= 3);

  // Una orden ya reflejada por la API deja de necesitar el estado optimista.
  useEffect(() => {
    setOptimista((prev) => {
      const sig = { ...prev };
      let cambio = false;
      for (const a of areas)
        for (const d of a.devices)
          if (d.id in sig && (d.state?.state === "on") === sig[d.id]) {
            delete sig[d.id];
            cambio = true;
          }
      return cambio ? sig : prev;
    });
  }, [areas]);

  useEffect(() => () => clearTimeout(avisoT.current), []);

  const encendido = (d: Equipo) => (d.id in optimista ? optimista[d.id] : d.state?.state === "on");

  function avisar(a: Aviso, ms?: number) {
    clearTimeout(avisoT.current);
    setAviso(a);
    if (ms) avisoT.current = setTimeout(() => setAviso(null), ms);
  }

  function comandar(d: Equipo, on: boolean) {
    setOptimista((o) => ({ ...o, [d.id]: on }));
    avisar({ texto: `Enviando orden a ${d.name}…`, tipo: "enviando" });
    send.mutate(
      { deviceId: d.id, action: on ? "on" : "off" },
      {
        onSuccess: () => {
          avisar({ texto: `${d.name} · ${on ? "encendido" : "apagado"} · orden confirmada`, tipo: "ok" }, 2800);
          qc.invalidateQueries({ queryKey: ["areas"] });
        },
        onError: (err) => {
          setOptimista((o) => {
            const sig = { ...o };
            delete sig[d.id];
            return sig;
          });
          avisar({ texto: extractErrorMessage(err, `No se pudo enviar la orden a ${d.name}`), tipo: "error" }, 5000);
        },
      },
    );
  }

  function elegirArea(a: Area) {
    setAreaId(a.id);
    setSel(null);
    setFase(a.points && a.points.length >= 3 ? "relieve" : "interior");
  }

  // ---------- Indicadores del nivel ----------
  const kpi = useMemo(() => {
    let luces = 0, lucesOn = 0, aires = 0, airesOn = 0, atencion = 0;
    const temps: number[] = [];
    const co2s: number[] = [];
    for (const a of areas) {
      const e = equiposDe(a);
      luces += e.luces.length;
      lucesOn += e.luces.filter(encendido).length;
      aires += e.aires.length;
      airesOn += e.aires.filter(encendido).length;
      const amb = ambienteDe(a);
      if (amb.temp !== undefined) temps.push(amb.temp);
      if (amb.co2 !== undefined) co2s.push(amb.co2);
      if (amb.co2 !== undefined && amb.co2 >= CO2_ALTO) atencion++;
    }
    const prom = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : undefined);
    return { luces, lucesOn, aires, airesOn, atencion, temp: prom(temps), co2: prom(co2s) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas, optimista]);

  // ---------- Camara del plano ----------
  const enInterior = fase === "interior";
  const c = area?.points && area.points.length >= 3 ? centro(area.points) : [IW / 2, IH / 2];
  const Z = fase === "relieve" ? 1.35 : 1;
  // La camara mueve el contenedor del render (los % son de la propia imagen): centra el area y acerca.
  const zc = enInterior ? 2.6 : Z;
  const camara: CSSProperties = {
    transform: zc > 1 ? `translate(${-(c[0] / IW - 0.5) * zc * 100}%, ${-(c[1] / IH - 0.5) * zc * 100}%) scale(${zc})` : "none",
  };
  const fondoPlano = noche
    ? "radial-gradient(ellipse at 50% 45%, #50648a 0%, #2a3754 55%, #121a2b 100%)"
    : "radial-gradient(ellipse at 50% 40%, #f4f7fb 0%, #dfe6ef 55%, #bfcad9 100%)";

  function onMover(e: PointerEvent<HTMLDivElement>) {
    if (enInterior || !inclinacion.current) return;
    const b = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - b.left) / b.width - 0.5;
    const py = (e.clientY - b.top) / b.height - 0.5;
    inclinacion.current.style.transform = `perspective(1600px) rotateX(${-py * 5}deg) rotateY(${px * 6}deg)`;
  }
  function onSalir() {
    if (inclinacion.current) inclinacion.current.style.transform = "perspective(1600px)";
  }

  // ---------- Areas dibujadas sobre el render ----------
  const dibujo = conPlano.map((a) => {
    const e = equiposDe(a);
    const amb = ambienteDe(a);
    const on = e.luces.filter(encendido).length;
    const alto = amb.co2 !== undefined && amb.co2 >= CO2_ALTO;
    const priv = e.privacidad.some((p) => privacidadActiva(p, encendido));
    let fill = "rgba(255,255,255,0.001)";
    let stroke = "rgba(124,196,255,.6)";
    let brillo = "rgba(0,0,0,0)";
    let valor = "";
    if (modo === "estado") {
      if (alto) {
        fill = "rgba(255,93,93,.26)"; stroke = "#ff6b6b"; brillo = "rgba(255,80,80,.9)";
      } else if (on) {
        fill = rgba(AMBAR, noche ? 0.1 : 0.16); stroke = "rgba(252,211,77,.95)";
        brillo = noche ? rgba([255, 190, 90], 0.35 + (0.6 * on) / e.luces.length) : "rgba(0,0,0,0)";
      } else if (e.luces.length) {
        fill = "rgba(2,6,23,.5)"; stroke = "rgba(148,163,184,.8)";
      }
      valor = e.luces.length ? `${on}/${e.luces.length}` : amb.temp !== undefined ? `${fmt(amb.temp)}°` : "";
    } else if (modo === "temp") {
      if (amb.temp !== undefined) {
        const col = colTemp(amb.temp);
        fill = rgba(col, 0.42); stroke = rgba(col, 0.95); brillo = noche ? rgba(col, 0.7) : brillo; valor = `${fmt(amb.temp)} °C`;
      } else valor = "sin dato";
    } else {
      if (amb.co2 !== undefined) {
        const col = colCo2(amb.co2);
        fill = rgba(col, 0.42); stroke = rgba(col, 0.95); brillo = noche ? rgba(col, 0.7) : brillo; valor = `${Math.round(amb.co2)} ppm`;
      } else valor = "sin sensor";
    }
    // Areas que todavia no tienen equipos conectados: se ven en el plano, marcadas como pendientes.
    const sinAutomatizar = a.devices.length === 0;
    if (sinAutomatizar) {
      fill = "rgba(148,163,184,.08)";
      stroke = "rgba(148,163,184,.75)";
      brillo = "rgba(0,0,0,0)";
      valor = "sin automatizar";
    }
    const punto = sinAutomatizar ? "#94a3b8" : alto ? "#ff5d5d" : on ? "#f5b544" : e.sensores.length ? "#34d399" : "#7cc4ff";
    return { a, e, on, alto, priv, fill, stroke, brillo, valor, punto, c: centro(a.points!) };
  });

  const seg = (act: boolean) =>
    `min-h-[40px] rounded-[9px] px-3 text-[13px] font-semibold transition-colors ${act ? "bg-white/15 text-white" : "text-slate-400 hover:text-slate-200"}`;
  const vidrio = "border border-white/10 bg-[rgba(10,18,34,.72)] backdrop-blur-xl";
  const etiquetaLuz: Record<ModoLuz, string> = { auto: "Auto", dia: "Día", noche: "Noche" };

  return (
    <div className="flex flex-col gap-4">
      {/* Indicadores */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {[
          { l: "Luces encendidas", v: `${kpi.lucesOn} / ${kpi.luces}`, c: "#f5b544", p: kpi.luces ? kpi.lucesOn / kpi.luces : 0 },
          { l: "Aires encendidos", v: `${kpi.airesOn} / ${kpi.aires}`, c: "#22c3ee", p: kpi.aires ? kpi.airesOn / kpi.aires : 0 },
          { l: "Temperatura promedio", v: kpi.temp !== undefined ? `${fmt(kpi.temp)} °C` : "—", c: "#34d399", p: kpi.temp !== undefined ? (kpi.temp - 16) / 14 : 0 },
          { l: "CO₂ promedio", v: kpi.co2 !== undefined ? `${Math.round(kpi.co2)} ppm` : "—", c: "#a78bfa", p: kpi.co2 !== undefined ? kpi.co2 / 1500 : 0 },
          { l: "Áreas con CO₂ alto", v: String(kpi.atencion), c: kpi.atencion ? "#ff5d5d" : "#34d399", p: kpi.atencion ? 1 : 0 },
        ].map((k) => (
          <div key={k.l} className="rounded-2xl border border-slate-800 bg-slate-900/70 px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="h-2 w-2 rounded-full" style={{ background: k.c }} />
              {k.l}
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-50">{k.v}</div>
            <div className="mt-2 h-1 overflow-hidden rounded bg-slate-800">
              <div className="h-full rounded transition-all duration-500" style={{ width: `${Math.max(0, Math.min(100, k.p * 100))}%`, background: k.c }} />
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* Escena */}
        <section
          aria-label="Vista 3D del nivel"
          onPointerMove={onMover}
          onPointerLeave={onSalir}
          className="relative h-[520px] overflow-hidden rounded-3xl border border-white/10 transition-[background] duration-700 md:h-[700px]"
          style={{ background: "radial-gradient(ellipse at 50% 35%, #1b2a45 0%, #0a1221 55%, #04070d 100%)" }}
        >
          {/* ---- Plano y relieve ---- */}
          <div
            className="absolute inset-0 transition-opacity duration-700"
            style={enInterior ? { opacity: 0, pointerEvents: "none" } : { opacity: 1 }}
          >
            {/* El fondo va en la misma capa que el render para que la mezcla "multiply" quite el blanco de la imagen. */}
            <div
              ref={inclinacion}
              className="absolute inset-0 flex items-center justify-center transition-[transform,background] duration-300 ease-out"
              style={{ transform: "perspective(1600px)", background: fondoPlano }}
            >
              <div
                className="relative w-[min(96%,1180px)] transition-transform duration-1000 ease-[cubic-bezier(.5,0,.2,1)]"
                style={{ aspectRatio: `${IW} / ${IH}`, ...camara }}
              >
                <img
                  src={imagen}
                  alt="Render isométrico del nivel"
                  className="absolute inset-0 h-full w-full mix-blend-multiply transition-[filter] duration-700"
                  style={{ filter: noche ? "saturate(.7)" : "none" }}
                  draggable={false}
                />
                <svg viewBox={`0 0 ${IW} ${IH}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label="Áreas del nivel">
                  <defs>
                    <filter id="e3Brillo" x="-40%" y="-40%" width="180%" height="180%">
                      <feGaussianBlur stdDeviation="14" />
                    </filter>
                    <mask id="e3Hueco">
                      <rect x={-2000} y={-2000} width={5400} height={4800} fill="white" />
                      {fase === "relieve" && area?.points && <polygon points={pts(area.points)} fill="black" />}
                    </mask>
                  </defs>
                  <g style={{ mixBlendMode: "screen" }}>
                    {dibujo.map((d) => (
                      <polygon
                        key={`g-${d.a.id}`}
                        points={pts(d.a.points!)}
                        fill={d.brillo}
                        filter="url(#e3Brillo)"
                        className={d.alto && modo === "estado" ? "animate-[e3Alarma_1.4s_ease-in-out_infinite]" : undefined}
                        style={{ pointerEvents: "none" }}
                      />
                    ))}
                  </g>
                  <rect
                    x={-2000} y={-2000} width={5400} height={4800} fill="#04070d" mask="url(#e3Hueco)"
                    style={{ pointerEvents: "none", transition: "opacity .6s", opacity: fase === "relieve" ? 0.62 : 0 }}
                  />
                  {fase === "relieve" && area?.points && <polygon points={pts(area.points)} fill="#05080f" style={{ pointerEvents: "none" }} />}
                  {fase === "plano" &&
                    dibujo.map((d) => (
                      <g key={d.a.id} onClick={() => elegirArea(d.a)} className="cursor-pointer">
                        <polygon points={pts(d.a.points!)} fill="none" stroke="rgba(2,6,23,.85)" strokeWidth={7} strokeLinejoin="round" />
                        <polygon
                          points={pts(d.a.points!)}
                          fill={d.fill}
                          stroke={d.stroke}
                          strokeWidth={3}
                          strokeLinejoin="round"
                          className="transition-[fill,stroke] duration-300 hover:[stroke:#fff]"
                          style={{ pointerEvents: "all" }}
                        />
                        {/* Privacidad encendida = vidrio opaco (esmerilado); apagada = transparente (no se dibuja nada). */}
                        {d.priv && <polygon points={pts(d.a.points!)} fill="rgba(238,243,248,.9)" stroke="rgba(255,255,255,.95)" strokeWidth={2} style={{ pointerEvents: "none" }} />}
                      </g>
                    ))}
                </svg>

                {/* Area levantada en relieve */}
                {fase === "relieve" && area?.points && (
                  <>
                    {Array.from({ length: 9 }, (_, i) => (
                      <img
                        key={`${area.id}-${i}`}
                        src={imagen}
                        alt=""
                        aria-hidden="true"
                        draggable={false}
                        className="pointer-events-none absolute inset-0 h-full w-full animate-[e3Rise_.9s_cubic-bezier(.2,.8,.2,1)]"
                        style={{
                          clipPath: clip(area.points!),
                          WebkitClipPath: clip(area.points!),
                          transform: `translateY(${-(i + 1) * 5}px)${i === 8 ? " scale(1.015)" : ""}`,
                          filter: i === 8 ? `drop-shadow(0 26px 24px rgba(0,0,0,.55)) brightness(${noche ? 0.85 : 1.05})` : `brightness(${0.28 + i * 0.05}) saturate(.6)`,
                        }}
                      />
                    ))}
                    <svg
                      viewBox={`0 0 ${IW} ${IH}`}
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 h-full w-full animate-[e3Rise_.9s_cubic-bezier(.2,.8,.2,1)] overflow-visible"
                      style={{ transform: "translateY(-45px) scale(1.015)", filter: "drop-shadow(0 0 10px rgba(124,196,255,.9))" }}
                    >
                      <polygon points={pts(area.points)} fill="none" stroke="#9fe1ff" strokeWidth={3} />
                    </svg>
                    <div className="absolute z-10" style={{ left: `${(c[0] / IW) * 100}%`, top: `${(c[1] / IH) * 100}%`, transform: `translate(-50%, calc(-100% - 70px)) scale(${1 / Z})`, transformOrigin: "bottom center" }}>
                      <button
                        type="button"
                        onClick={() => { setFase("interior"); setSel(null); }}
                        className="flex min-h-[52px] items-center gap-2 whitespace-nowrap rounded-full bg-sky-600 px-6 text-[15px] font-bold text-white shadow-[0_12px_30px_rgba(29,111,224,.5)] animate-[e3Pulse_1.6s_ease-out_infinite] hover:bg-sky-500"
                      >
                        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                          <path d="M10 17l5-5-5-5" />
                          <path d="M15 12H3" />
                        </svg>
                        Entrar a {area.name}
                      </button>
                    </div>
                  </>
                )}

                {/* Etiquetas flotantes */}
                {fase === "plano" &&
                  etiquetas &&
                  dibujo.map((d) => (
                    <div key={`b-${d.a.id}`} className="absolute h-0 w-0" style={{ left: `${(d.c[0] / IW) * 100}%`, top: `${(d.c[1] / IH) * 100}%` }}>
                      {d.alto && (
                        <span className="pointer-events-none absolute left-0 top-0 h-[18px] w-[18px] rounded-full border-2 animate-[e3Ping_1.8s_ease-out_infinite]" style={{ borderColor: d.punto }} />
                      )}
                      <span className="pointer-events-none absolute -left-px bottom-0 h-8 w-0.5" style={{ background: `linear-gradient(to top, ${d.punto}, transparent)` }} />
                      <button
                        type="button"
                        onClick={() => elegirArea(d.a)}
                        aria-label={`${d.a.name}${d.valor ? `, ${d.valor}` : ""}`}
                        className="absolute bottom-8 left-0 flex min-h-[30px] -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-white/15 bg-[rgba(8,14,26,.76)] px-2.5 text-[11px] text-slate-50 shadow-[0_8px_22px_rgba(0,0,0,.4)] backdrop-blur-md hover:border-sky-300"
                      >
                        <span className="h-[7px] w-[7px] rounded-full" style={{ background: d.punto, boxShadow: `0 0 8px ${d.punto}` }} />
                        <span className="font-semibold">{d.a.name}</span>
                        {d.valor && <span className="tabular-nums text-slate-300">{d.valor}</span>}
                        {capas.luces && d.e.luces.length > 0 && modo !== "estado" && (
                          <span className="flex items-center gap-0.5 text-amber-200">
                            <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18h6M10 22h4" /><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" /></svg>
                            {d.on}/{d.e.luces.length}
                          </span>
                        )}
                        {capas.aires && d.e.aires.length > 0 && (
                          <span className="flex items-center gap-0.5 text-cyan-200">
                            <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 2v20M4.9 7l14.2 10M4.9 17L19.1 7" /></svg>
                            {d.e.aires.filter(encendido).length}/{d.e.aires.length}
                          </span>
                        )}
                        {capas.sensores && d.e.sensores.length > 0 && modo === "estado" && (() => {
                          const amb = ambienteDe(d.a);
                          return amb.co2 !== undefined ? <span className="text-emerald-200">{Math.round(amb.co2)} ppm</span> : null;
                        })()}
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          </div>

          {/* ---- Interior 3D ---- */}
          <div
            className="absolute inset-0 transition-[opacity,transform] delay-200 duration-1000 ease-[cubic-bezier(.2,.8,.2,1)]"
            style={enInterior ? { opacity: 1, transform: "none" } : { opacity: 0, transform: "scale(.55) rotate(-8deg)", pointerEvents: "none" }}
          >
            {enInterior && area && <CuartoInterior area={area} encendido={encendido} noche={noche} seleccion={sel} onSelect={setSel} />}
            {enInterior && (
              <button
                type="button"
                onClick={() => { setFase(area?.points && area.points.length >= 3 ? "relieve" : "plano"); setSel(null); }}
                aria-label="Volver al plano del nivel"
                className="absolute bottom-4 left-4 w-[190px] overflow-hidden rounded-2xl border border-sky-400/50 bg-[#dfe6ef] p-0 shadow-[0_10px_30px_rgba(0,0,0,.5)]"
                style={{ aspectRatio: `${IW} / ${IH}` }}
              >
                <img src={imagen} alt="" className="absolute inset-0 h-full w-full mix-blend-multiply" draggable={false} />
                {area?.points && (
                  <svg viewBox={`0 0 ${IW} ${IH}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
                    <polygon points={pts(area.points)} fill="rgba(29,111,224,.45)" stroke="#1d6fe0" strokeWidth={8} />
                  </svg>
                )}
                <span className="absolute bottom-1.5 left-1.5 rounded-md bg-slate-950/80 px-2 py-0.5 text-[11px] font-bold text-white">‹ Volver al plano</span>
              </button>
            )}
          </div>

          {/* ---- Superposiciones del plano ---- */}
          {!enInterior && (
            <>
              <div className="pointer-events-none absolute left-5 top-4 max-w-[60%]">
                <div className={`text-xs uppercase tracking-[.12em] ${noche || fase === "relieve" ? "text-slate-300" : "text-slate-600"}`}>
                  {fase === "plano" ? "Paso 1 · Elige un área" : "Paso 2 · Área en relieve"}
                </div>
                <div className={`mt-1 text-2xl font-semibold md:text-3xl ${noche || fase === "relieve" ? "text-slate-50" : "text-slate-900"}`}>{fase === "plano" ? "Vista del edificio" : area?.name}</div>
              </div>
              {fase === "relieve" && area && (
                <div className={`absolute bottom-24 left-4 w-[300px] max-w-[calc(100%-32px)] rounded-2xl p-4 text-slate-100 ${vidrio}`}>
                  <div className="text-lg font-semibold">{area.name}</div>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                    {(() => {
                      const e = equiposDe(area);
                      const amb = ambienteDe(area);
                      return [
                        ["Luces", `${e.luces.filter(encendido).length}/${e.luces.length}`],
                        ["Aires", `${e.aires.filter(encendido).length}/${e.aires.length}`],
                        ["Temperatura", amb.temp !== undefined ? `${fmt(amb.temp)} °C` : "—"],
                        ["CO₂", amb.co2 !== undefined ? `${Math.round(amb.co2)} ppm` : "—"],
                      ].map(([l, v]) => (
                        <div key={l} className="rounded-xl bg-white/5 p-2">
                          <div className="text-[11px] text-slate-400">{l}</div>
                          <div className="font-semibold">{v}</div>
                        </div>
                      ));
                    })()}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button type="button" onClick={() => setFase("interior")} className="min-h-[44px] flex-1 rounded-xl bg-sky-600 font-bold text-white hover:bg-sky-500">
                      Entrar
                    </button>
                    <button type="button" onClick={() => { setFase("plano"); setSel(null); }} className="min-h-[44px] rounded-xl border border-white/15 px-3.5 font-semibold hover:bg-white/5">
                      Otra área
                    </button>
                  </div>
                </div>
              )}

              {/* Dock */}
              <div className={`absolute bottom-4 left-1/2 flex max-w-[calc(100%-24px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-2xl p-1.5 shadow-[0_18px_50px_rgba(0,0,0,.45)] ${vidrio}`}>
                <div role="group" aria-label="Luz de la escena" className="flex gap-0.5 rounded-xl bg-white/5 p-0.5">
                  {(["auto", "dia", "noche"] as ModoLuz[]).map((m) => (
                    <button key={m} type="button" aria-pressed={modoLuz === m} onClick={() => setModoLuz(m)} className={seg(modoLuz === m)}>
                      {etiquetaLuz[m]}
                      {m === "auto" && modoLuz === "auto" && <span className="ml-1 text-[11px] font-normal text-slate-300">({nocheAuto ? "noche" : "día"})</span>}
                    </button>
                  ))}
                </div>
                <div role="group" aria-label="Qué colorear" className="flex gap-0.5 rounded-xl bg-white/5 p-0.5">
                  {([["estado", "Estado"], ["temp", "Temperatura"], ["co2", "CO₂"]] as [ModoColor, string][]).map(([m, l]) => (
                    <button key={m} type="button" aria-pressed={modo === m} onClick={() => setModo(m)} className={seg(modo === m)}>
                      {l}
                    </button>
                  ))}
                </div>
                <div role="group" aria-label="Capas" className="flex gap-0.5">
                  {([["luces", "Luces", "#f5b544"], ["aires", "Aires", "#22c3ee"], ["sensores", "Sensores", "#34d399"]] as const).map(([k, l, col]) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={capas[k]}
                      onClick={() => setCapas((cp) => ({ ...cp, [k]: !cp[k] }))}
                      className={`${seg(capas[k])} flex items-center gap-1.5 border border-white/10`}
                    >
                      <span className="h-2 w-2 rounded-full border-[1.5px]" style={{ borderColor: col, background: capas[k] ? col : "transparent" }} />
                      {l}
                    </button>
                  ))}
                </div>
                <button type="button" aria-pressed={etiquetas} onClick={() => setEtiquetas((v) => !v)} className={`${seg(etiquetas)} border border-white/10`}>
                  Etiquetas
                </button>
              </div>

              {/* Leyenda */}
              <div className={`absolute right-4 top-4 hidden max-w-[44%] flex-wrap gap-x-3 gap-y-1 rounded-xl px-3 py-2 text-[11px] text-slate-200 md:flex ${vidrio}`}>
                {(modo === "estado"
                  ? [["Luces encendidas", "#fcd34d"], ["Apagadas", "#94a3b8"], ["Solo sensores", "#7cc4ff"], ["CO₂ alto", "#ff6b6b"]]
                  : modo === "temp"
                    ? [["< 21 °C", "#3b6ef6"], ["21–23", "#22c3ee"], ["23–25", "#34d399"], ["25–27", "#fb923c"], ["≥ 27", "#ff5d5d"]]
                    : [["< 800 ppm", "#34d399"], ["800–1 000", "#facc15"], ["1 000–1 200", "#fb923c"], ["≥ 1 200", "#ff5d5d"]]
                ).map(([l, col]) => (
                  <span key={l} className="flex items-center gap-1.5">
                    <span className="h-2.5 w-3.5 rounded-sm border" style={{ borderColor: col, background: `${col}66` }} />
                    {l}
                  </span>
                ))}
                <span className="w-full text-slate-400">
                  Día/noche automático: día de {String(HORA_DIA).padStart(2, "0")}:00 a {HORA_NOCHE}:00
                </span>
              </div>
            </>
          )}

          {/* Aviso de orden */}
          {aviso && (
            <div
              role="status"
              className={`absolute left-1/2 z-30 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-2 rounded-2xl border bg-[rgba(8,14,26,.94)] px-4 py-3 text-[13px] font-semibold text-slate-50 shadow-[0_14px_40px_rgba(0,0,0,.5)] animate-[e3Aviso_.3s_ease] ${
                enInterior ? "bottom-4" : "bottom-24"
              }`}
              style={{ borderColor: aviso.tipo === "ok" ? "rgba(52,211,153,.5)" : aviso.tipo === "error" ? "rgba(255,93,93,.6)" : "rgba(124,196,255,.4)" }}
            >
              {aviso.tipo === "enviando" && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />}
              {aviso.tipo === "ok" && (
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
              )}
              {aviso.texto}
            </div>
          )}
        </section>

        {/* Panel de control */}
        <aside
          aria-label="Panel de control"
          className="overflow-y-auto rounded-3xl border border-sky-400/20 bg-gradient-to-b from-[rgba(20,36,64,.85)] to-[rgba(8,14,26,.95)] text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,.06)] xl:max-h-[700px]"
        >
          <PanelEquipo
            area={area}
            seleccion={sel}
            encendido={encendido}
            comandar={comandar}
            onSelect={(id) => {
              setSel(id);
              if (id && fase !== "interior") setFase("interior");
            }}
            onOpenClimate={onOpenClimate}
            dentro={enInterior}
          />
        </aside>
      </div>

      {/* Todas las areas del nivel (tambien las que aun no tienen contorno en el plano) */}
      <div className="flex flex-wrap gap-2">
        {areas.map((a) => {
          const e = equiposDe(a);
          const act = a.id === areaId;
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => elegirArea(a)}
              className={`flex min-h-[40px] items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                act ? "border-sky-400/60 bg-sky-500/15 text-sky-100" : "border-slate-800 bg-slate-900/70 text-slate-300 hover:bg-slate-800/70"
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: e.luces.some(encendido) ? "#f5b544" : a.devices.length ? "#7cc4ff" : "#475569" }} />
              {a.name}
              <span className="font-normal text-slate-500">{a.devices.length}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
