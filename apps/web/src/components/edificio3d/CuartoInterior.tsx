import { CSSProperties, PointerEvent, ReactNode, useEffect, useRef, useState } from "react";
import type { Area } from "../../api/areas";
import { equiposDe, fmt, privacidadActiva, type Equipo } from "./clasificar";

/** Medidas del cuarto en px "del mundo 3D". */
const W = 640;
const D = 420;
const HW = 170;
export const TECLADO = "__teclado__";

type Tipo = "control" | "abierta" | "sala" | "oficina";

function tipoCuarto(nombre: string): Tipo {
  if (/\bcct\b|monitoreo|noc|control/i.test(nombre)) return "control";
  if (/cowork|abierta|operativo|experience/i.test(nombre)) return "abierta";
  if (/sala|reuni|presiden|junta/i.test(nombre)) return "sala";
  return "oficina";
}

/** Caja 3D (tapa + 4 lados) para los muebles. */
function Caja({ x, y, z = 0, w, d, h, top, lado, oscuro }: { x: number; y: number; z?: number; w: number; d: number; h: number; top: string; lado: string; oscuro: string }) {
  const f: CSSProperties = { position: "absolute", boxSizing: "border-box" };
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: d, transformStyle: "preserve-3d", transform: `translateZ(${z}px)`, pointerEvents: "none" }}>
      <div style={{ ...f, left: 0, top: 0, width: w, height: d, background: top, transform: `translateZ(${h}px)` }} />
      <div style={{ ...f, left: 0, top: d, width: w, height: h, background: lado, transformOrigin: "top", transform: "rotateX(90deg)" }} />
      <div style={{ ...f, left: 0, top: 0, width: w, height: h, background: oscuro, transformOrigin: "top", transform: "rotateX(90deg)" }} />
      <div style={{ ...f, left: w, top: 0, width: h, height: d, background: oscuro, transformOrigin: "left", transform: "rotateY(-90deg)" }} />
      <div style={{ ...f, left: 0, top: 0, width: h, height: d, background: lado, transformOrigin: "left", transform: "rotateY(-90deg)" }} />
    </div>
  );
}

function muebles(tipo: Tipo): ReactNode[] {
  const out: ReactNode[] = [];
  let k = 0;
  const mesa = (x: number, y: number, w: number, d: number, top = "#e3e8ee", lado = "#a9b4c2", osc = "#8994a3") =>
    out.push(<Caja key={k++} x={x} y={y} w={w} d={d} h={38} top={top} lado={lado} oscuro={osc} />);
  const silla = (x: number, y: number) => out.push(<Caja key={k++} x={x} y={y} w={22} d={22} h={24} top="#36414f" lado="#252e3a" oscuro="#1c242f" />);
  const pantalla = (x: number, y: number) => out.push(<Caja key={k++} x={x} y={y} z={38} w={34} d={4} h={22} top="#0f1722" lado="#2b6cb0" oscuro="#0b111a" />);
  if (tipo === "control") {
    for (let r = 0; r < 3; r++) {
      mesa(150, 120 + r * 92, 420, 34);
      for (let c = 0; c < 5; c++) {
        pantalla(170 + c * 80, 122 + r * 92);
        silla(176 + c * 80, 166 + r * 92);
      }
    }
  } else if (tipo === "abierta") {
    for (const [x, y] of [[110, 110], [360, 110], [110, 260], [360, 260]]) {
      mesa(x, y, 170, 64);
      pantalla(x + 30, y + 4);
      pantalla(x + 100, y + 4);
      silla(x + 36, y + 74);
      silla(x + 106, y + 74);
    }
  } else if (tipo === "sala") {
    mesa(170, 150, 300, 110, "#f1f3f5", "#c6ccd3", "#aab1ba");
    for (let c = 0; c < 5; c++) {
      silla(185 + c * 58, 118);
      silla(185 + c * 58, 272);
    }
  } else {
    mesa(220, 190, 220, 76, "#b88b5c", "#8d6844", "#6e5034");
    pantalla(280, 194);
    pantalla(340, 194);
    silla(310, 280);
    out.push(<Caja key={k++} x={520} y={200} w={90} d={46} h={120} top="#cfd5dc" lado="#9aa4b0" oscuro="#7f8994" />);
  }
  return out;
}

function posLamparas(n: number): [number, number][] {
  if (n === 0) return [];
  const cols = n === 1 ? 1 : n <= 4 ? 2 : 3;
  const filas = Math.ceil(n / cols);
  return Array.from({ length: n }, (_, i) => {
    const c = i % cols;
    const f = Math.floor(i / cols);
    return [W * ((c + 1) / (cols + 1)), D * ((f + 1) / (filas + 1))] as [number, number];
  });
}

export default function CuartoInterior({
  area,
  encendido,
  noche,
  seleccion,
  onSelect,
}: {
  area: Area;
  encendido: (d: Equipo) => boolean;
  noche: boolean;
  seleccion: string | null;
  onSelect: (id: string) => void;
}) {
  const { luces, privacidad, aires, sensores } = equiposDe(area);
  const caja = useRef<HTMLDivElement>(null);
  const [rot, setRot] = useState(-34);
  const [tilt, setTilt] = useState(58);
  const [zoom, setZoom] = useState(0.95);
  const [anim, setAnim] = useState(true);
  const [orbita, setOrbita] = useState(false);
  const arrastre = useRef<{ x: number; y: number; rot: number; tilt: number; movido: boolean } | null>(null);

  // Ajusta el zoom inicial al ancho disponible (en celular el cuarto no cabe a escala 1).
  useEffect(() => {
    const ancho = caja.current?.offsetWidth ?? 900;
    setZoom(Math.max(0.42, Math.min(0.95, ancho / 1000)));
  }, [area.id]);

  useEffect(() => {
    if (!orbita) return;
    const t = setInterval(() => setRot((r) => r + 0.6), 40);
    return () => clearInterval(t);
  }, [orbita]);

  function onDown(e: PointerEvent<HTMLDivElement>) {
    arrastre.current = { x: e.clientX, y: e.clientY, rot, tilt, movido: false };
  }
  function onMove(e: PointerEvent<HTMLDivElement>) {
    const a = arrastre.current;
    if (!a) return;
    const dx = e.clientX - a.x;
    const dy = e.clientY - a.y;
    if (!a.movido && Math.abs(dx) + Math.abs(dy) < 4) return;
    a.movido = true;
    setAnim(false);
    setRot(a.rot + dx * 0.35);
    setTilt(Math.max(30, Math.min(75, a.tilt - dy * 0.2)));
  }
  function onUp() {
    arrastre.current = null;
  }

  const lamps = posLamparas(luces.length);
  const brillo = luces.length ? luces.filter(encendido).length / luces.length : 0;
  const base = noche ? 18 : 40;
  const tono = Math.round(base + (noche ? 78 : 56) * brillo);
  const anillo = (id: string): CSSProperties =>
    seleccion === id ? { boxShadow: "0 0 0 3px #7cc4ff, 0 0 26px rgba(124,196,255,.8)" } : {};
  const trans = anim ? "transform .8s cubic-bezier(.2,.7,.2,1)" : "none";
  const billboard = `rotateZ(${-rot}deg) rotateX(${-tilt}deg)`;
  const privOn = privacidad.some((p) => privacidadActiva(p, encendido));

  // Equipos en la pared del fondo: botonera y sensores a la izquierda, aires hacia la derecha.
  const airesPared = aires.slice(0, 4);
  const xAire = (i: number) => W - 16 - (airesPared.length - i) * 124;
  const sensoresPared = sensores.slice(0, 3);

  const etiquetas: { id: string; nombre: string; x: number; y: number; z: number; color: string }[] = [];
  luces.forEach((l, i) => etiquetas.push({ id: l.id, nombre: l.name, x: lamps[i][0], y: lamps[i][1], z: 168, color: encendido(l) ? "#f5b544" : "#7f8da0" }));
  airesPared.forEach((a, i) => etiquetas.push({ id: a.id, nombre: a.name, x: xAire(i) + 56, y: 0, z: HW - 4, color: encendido(a) ? "#22c3ee" : "#7f8da0" }));
  sensoresPared.forEach((s, i) => etiquetas.push({ id: s.id, nombre: s.name, x: 150 + i * 70 + 27, y: 0, z: HW - 4, color: "#34d399" }));
  if (luces.length + privacidad.length > 0) etiquetas.push({ id: TECLADO, nombre: "Interruptores", x: 78, y: 0, z: HW - 110, color: "#c4b5fd" });

  return (
    <div
      ref={caja}
      className="absolute inset-0 cursor-grab touch-none select-none active:cursor-grabbing"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={onUp}
    >
      <div className="absolute inset-0" style={{ perspective: 1700, perspectiveOrigin: "50% 30%" }}>
        <div
          style={{
            position: "absolute", left: "50%", top: "56%", width: W, height: D, marginLeft: -W / 2, marginTop: -D / 2,
            transformStyle: "preserve-3d", transition: trans,
            transform: `rotateX(${tilt}deg) rotateZ(${rot}deg) scale(${zoom})`,
          }}
        >
          {/* Piso: se aclara con las luces encendidas */}
          <div
            style={{
              position: "absolute", inset: 0, borderRadius: 4, transition: "background-color .5s",
              backgroundColor: `rgb(${tono},${tono + 6},${tono + 16})`,
              backgroundImage: "linear-gradient(rgba(255,255,255,.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.06) 1px, transparent 1px)",
              backgroundSize: "40px 40px", boxShadow: "0 0 120px rgba(29,111,224,.25)",
            }}
          />
          {luces.map((l, i) => (
            <div
              key={`pool-${l.id}`}
              style={{
                position: "absolute", left: lamps[i][0] - 150, top: lamps[i][1] - 150, width: 300, height: 300, borderRadius: "50%",
                pointerEvents: "none", transition: "opacity .5s", opacity: encendido(l) ? (noche ? 0.95 : 0.6) : 0,
                background: "radial-gradient(circle, rgba(255,205,120,.75), rgba(255,205,120,0) 70%)", transform: "translateZ(1px)",
              }}
            />
          ))}

          {/* Pared del fondo (con los equipos montados) */}
          <div
            style={{
              position: "absolute", left: 0, top: -HW, width: W, height: HW, transformOrigin: "bottom", transform: "rotateX(-90deg)",
              background: "linear-gradient(180deg, #1a2436, #263247)", borderBottom: "2px solid #3c4b63",
            }}
          >
            {luces.length + privacidad.length > 0 && (
              <button
                type="button"
                aria-label="Botonera de interruptores"
                onClick={() => onSelect(TECLADO)}
                className="absolute flex flex-col items-center gap-1.5 rounded-[10px] border border-[#3c4b63] p-2 hover:brightness-125"
                style={{ left: 28, top: 68, width: 100, height: 92, background: "linear-gradient(180deg,#1c2533,#121924)", boxShadow: "0 6px 14px rgba(0,0,0,.4)", ...anillo(TECLADO) }}
              >
                <span className="text-[8px] tracking-widest text-slate-400">SIASA</span>
                <span className="grid w-full grid-cols-2 gap-1">
                  {[...luces, ...privacidad].slice(0, 6).map((d) => (
                    <span key={d.id} className="relative h-[16px] rounded-[3px]" style={{ background: encendido(d) ? "#f2f5f8" : "#c9d0d8", boxShadow: "inset 0 -2px 0 rgba(0,0,0,.2)" }}>
                      <span className="absolute right-[3px] top-[3px] h-1 w-1 rounded-full" style={{ background: encendido(d) ? "#f59e0b" : "#64748b" }} />
                    </span>
                  ))}
                </span>
              </button>
            )}
            {sensoresPared.map((s, i) => {
              const r = s.state?.readings;
              const lcd = typeof r?.co2 === "number" ? `${Math.round(r.co2)}ppm` : typeof r?.temperature === "number" ? `${fmt(r.temperature)}°` : "--";
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-label={s.name}
                  onClick={() => onSelect(s.id)}
                  className="absolute flex items-center justify-center rounded-lg border border-[#cfd6de] hover:brightness-110"
                  style={{ left: 150 + i * 70, top: 20, width: 54, height: 42, background: "linear-gradient(180deg,#fff,#dfe4ea)", ...anillo(s.id) }}
                >
                  <span className="absolute -right-1.5 -top-1.5 h-3.5 w-3.5 rounded-full border-2 border-emerald-400 animate-[e3Wave_2.2s_ease-out_infinite]" />
                  <span className="rounded-[3px] bg-[#07261b] px-1 py-0.5 font-mono text-[9px] text-[#9ff5cf]">{lcd}</span>
                </button>
              );
            })}
            {airesPared.map((a, i) => {
              const on = encendido(a);
              const r = a.state?.readings;
              const set = typeof r?.setRoomTemp === "number" ? `${r.setRoomTemp}°` : on ? "ON" : "OFF";
              const vel = typeof r?.fanSpeed === "string" && /high|alta|3/i.test(r.fanSpeed) ? 0.6 : typeof r?.fanSpeed === "string" && /low|baja|1/i.test(r.fanSpeed) ? 1.4 : 1;
              return (
                <div key={a.id}>
                  <button
                    type="button"
                    aria-label={a.name}
                    onClick={() => onSelect(a.id)}
                    className="absolute flex items-center rounded-[8px_8px_12px_12px] border border-[#cfd6de] px-2.5 hover:brightness-110"
                    style={{ left: xAire(i), top: 22, width: 112, height: 36, background: "linear-gradient(180deg,#f6f8fa,#d9dee5)", boxShadow: "0 6px 12px rgba(0,0,0,.35)", ...anillo(a.id) }}
                  >
                    <span className="absolute right-2 top-[7px] h-1.5 w-1.5 rounded-full" style={{ background: on ? "#34d399" : "#5a6576" }} />
                    <span className="font-mono text-[11px] font-bold" style={{ color: on ? "#0e7490" : "#64748b" }}>{set}</span>
                    <span className="absolute bottom-[5px] left-2 right-2 h-[3px] rounded bg-[#c4ccd6]" />
                  </button>
                  {on &&
                    [0, 1, 2].map((k) => (
                      <span
                        key={k}
                        className="pointer-events-none absolute w-[3px] rounded animate-[e3Air_1.1s_linear_infinite]"
                        style={{
                          left: xAire(i) + 22 + k * 32, top: 62, height: 22,
                          background: "linear-gradient(to bottom, rgba(127,224,247,.9), rgba(127,224,247,0))",
                          animationDuration: `${vel}s`, animationDelay: `${k * 0.25}s`,
                        }}
                      />
                    ))}
                </div>
              );
            })}
          </div>
          {/* Pared lateral y bordes bajos para ver hacia adentro */}
          <div style={{ position: "absolute", left: -HW, top: 0, width: HW, height: D, transformOrigin: "right", transform: "rotateY(90deg)", background: "linear-gradient(90deg,#141d2c,#1f2a3d)", borderRight: "2px solid #3c4b63" }} />
          <div style={{ position: "absolute", left: 0, top: D, width: W, height: 14, transformOrigin: "top", transform: "rotateX(90deg)", background: "#34425a", pointerEvents: "none" }} />
          <div style={{ position: "absolute", left: W, top: 0, width: 14, height: D, transformOrigin: "left", transform: "rotateY(-90deg)", background: "#2b384d", pointerEvents: "none" }} />
          {privacidad.length > 0 && (
            <button
              type="button"
              aria-label={privacidad[0].name}
              onClick={() => onSelect(privacidad[0].id)}
              style={{
                position: "absolute", left: W, top: 0, width: HW, height: D, padding: 0, transformOrigin: "left", transform: "rotateY(-90deg)",
                transition: "background .6s", border: "1px solid rgba(200,225,255,.5)",
                // Encendido = vidrio opaco (esmerilado); apagado = transparente.
                background: privOn
                  ? "linear-gradient(180deg, rgba(242,246,250,.96), rgba(220,229,239,.92))"
                  : "linear-gradient(180deg, rgba(170,210,245,.10), rgba(170,210,245,.03))",
                ...anillo(privacidad[0].id),
              }}
            />
          )}

          {muebles(tipoCuarto(area.name))}

          {/* Lamparas colgantes */}
          {luces.map((l, i) => {
            const on = encendido(l);
            return (
              <div key={l.id}>
                <div style={{ position: "absolute", left: lamps[i][0], top: lamps[i][1], width: 2, height: 30, background: "#556274", transformOrigin: "top", transform: `translateZ(${HW - 2}px) rotateX(90deg)`, pointerEvents: "none" }} />
                <button
                  type="button"
                  aria-label={l.name}
                  onClick={() => onSelect(l.id)}
                  className="hover:brightness-125"
                  style={{
                    position: "absolute", left: lamps[i][0] - 50, top: lamps[i][1] - 14, width: 100, height: 28, borderRadius: 6, padding: 0,
                    transform: "translateZ(140px)", transition: "background .4s, box-shadow .4s",
                    border: `1px solid ${on ? "#ffe3a3" : "#4a5566"}`,
                    background: on ? "rgba(255,236,190,.95)" : "#2b3442",
                    boxShadow: on ? `0 0 ${noche ? 80 : 50}px ${noche ? 22 : 12}px rgba(255,200,110,.8)` : "none",
                    ...anillo(l.id),
                  }}
                />
              </div>
            );
          })}

          {/* Etiquetas que siempre miran a la camara */}
          {etiquetas.map((t) => {
            const sel = seleccion === t.id;
            return (
              <div
                key={`tag-${t.id}`}
                style={{ position: "absolute", left: t.x, top: t.y, width: 0, height: 0, transformStyle: "preserve-3d", transition: trans, transform: `translateZ(${t.z + 24}px) ${billboard}` }}
              >
                <button
                  type="button"
                  onClick={() => onSelect(t.id)}
                  className="absolute bottom-0 left-0 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 font-semibold text-slate-50"
                  style={{
                    minHeight: 28, fontSize: sel ? 13 : 11,
                    background: sel ? "rgba(17,40,76,.95)" : "rgba(6,11,20,.8)", borderColor: sel ? "#7cc4ff" : "rgba(255,255,255,.14)",
                  }}
                >
                  <span className="h-[7px] w-[7px] rounded-full" style={{ background: t.color, boxShadow: `0 0 8px ${t.color}` }} />
                  {t.nombre}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="pointer-events-none absolute left-5 top-4">
        <div className="text-xs uppercase tracking-[.12em] text-slate-400">Dentro del área</div>
        <div className="mt-1 text-3xl font-semibold text-slate-50">{area.name}</div>
        <div className="mt-1 text-[13px] text-slate-300">Arrastra para girar · toca un equipo para controlarlo</div>
      </div>
      <div className="absolute right-4 top-4 flex gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
        {[
          { l: "⟲", a: "Girar a la izquierda", f: () => { setAnim(true); setRot((r) => r - 45); } },
          { l: "⟳", a: "Girar a la derecha", f: () => { setAnim(true); setRot((r) => r + 45); } },
          { l: "−", a: "Alejar", f: () => { setAnim(true); setZoom((z) => Math.max(0.4, z - 0.12)); } },
          { l: "+", a: "Acercar", f: () => { setAnim(true); setZoom((z) => Math.min(1.6, z + 0.12)); } },
        ].map((b) => (
          <button key={b.a} type="button" aria-label={b.a} onClick={b.f} className="h-11 w-11 rounded-xl border border-white/15 bg-slate-950/70 text-lg text-slate-100 hover:bg-slate-800">
            {b.l}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={orbita}
          onClick={() => { setAnim(orbita); setOrbita((o) => !o); }}
          className={`h-11 rounded-xl border px-3.5 text-[13px] font-semibold text-slate-100 ${orbita ? "border-sky-400 bg-sky-600/50" : "border-white/15 bg-slate-950/70 hover:bg-slate-800"}`}
        >
          Órbita
        </button>
      </div>
    </div>
  );
}
