import { useEffect, useId, useRef, useState } from "react";
import { create } from "zustand";
import "./gravix-robot.css";

/**
 * Gravix dibujado como robot (SVG + CSS, sin librerias): flota, parpadea, sigue el cursor con la
 * mirada y saluda al pasarle el cursor. Su cara cambia segun lo que hace:
 *  - espera (cian): sonrisa.
 *  - escuchando (verde): ondas en las orejas.
 *  - pensando (violeta): los ojos se vuelven tres puntos.
 *  - hablando (azul): la boca se mueve como ecualizador.
 *  - alerta (ambar): tiembla y la antena parpadea (hay una alarma critica).
 * El estado lo publica Gravix.tsx en useGravixEstado para que otras pantallas (la tarjeta de Gravix
 * del Centro de mando) muestren el mismo robot en el mismo estado.
 */
export type EstadoRobot = "espera" | "escuchando" | "pensando" | "hablando" | "alerta";

export const COLOR_ROBOT: Record<EstadoRobot, { luz: string; ojo: string }> = {
  espera: { luz: "#22d3ee", ojo: "#67e8f9" },
  escuchando: { luz: "#34d399", ojo: "#6ee7b7" },
  pensando: { luz: "#a78bfa", ojo: "#c4b5fd" },
  hablando: { luz: "#38bdf8", ojo: "#7dd3fc" },
  alerta: { luz: "#f59e0b", ojo: "#fbbf24" },
};

export const TEXTO_ROBOT: Record<EstadoRobot, string> = {
  espera: "en línea",
  escuchando: "escuchando",
  pensando: "analizando",
  hablando: "hablando",
  alerta: "alarma activa",
};

export const useGravixEstado = create<{ estado: EstadoRobot; setEstado: (e: EstadoRobot) => void }>((set, get) => ({
  estado: "espera",
  setEstado: (estado) => {
    if (get().estado !== estado) set({ estado });
  },
}));

/** Posicion del cursor compartida por todos los robots (un solo listener). */
const cursor = { x: -1, y: -1, subs: new Set<() => void>() };
let escuchandoCursor = false;
function seguirCursor(fn: () => void) {
  cursor.subs.add(fn);
  if (!escuchandoCursor && typeof window !== "undefined") {
    escuchandoCursor = true;
    let pendiente = false;
    window.addEventListener(
      "pointermove",
      (e) => {
        cursor.x = e.clientX;
        cursor.y = e.clientY;
        if (pendiente) return;
        pendiente = true;
        requestAnimationFrame(() => {
          pendiente = false;
          cursor.subs.forEach((s) => s());
        });
      },
      { passive: true },
    );
  }
  return () => {
    cursor.subs.delete(fn);
  };
}

export default function GravixRobot({ estado, size = 64, mirar = true, cuerpo = true }: { estado: EstadoRobot; size?: number; mirar?: boolean; cuerpo?: boolean }) {
  const id = useId().replace(/:/g, "");
  const ref = useRef<SVGSVGElement | null>(null);
  const [ojo, setOjo] = useState({ x: 0, y: 0 });
  const c = COLOR_ROBOT[estado];

  useEffect(() => {
    if (!mirar) return;
    return seguirCursor(() => {
      const r = ref.current?.getBoundingClientRect();
      if (!r || r.width === 0) return;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height * 0.35;
      const dx = cursor.x - cx;
      const dy = cursor.y - cy;
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 300);
      const x = Math.round((dx / d) * 4 * k * 10) / 10;
      const y = Math.round((dy / d) * 3 * k * 10) / 10;
      setOjo((o) => (Math.abs(o.x - x) < 0.2 && Math.abs(o.y - y) < 0.2 ? o : { x, y }));
    });
  }, [mirar]);

  const alto = cuerpo ? 140 : 84;
  return (
    <svg
      ref={ref}
      className={`gxr gxr-${estado}`}
      viewBox={`0 0 120 ${alto}`}
      width={size}
      height={(size * alto) / 120}
      aria-hidden="true"
      style={{ overflow: "visible" }}
    >
      <defs>
        <linearGradient id={`${id}c`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f1f5f9" />
          <stop offset="1" stopColor="#94a3b8" />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e2e8f0" />
          <stop offset="1" stopColor="#64748b" />
        </linearGradient>
      </defs>
      {cuerpo && <ellipse className="gxr-sombra" cx="60" cy="134" rx="26" ry="4" fill={c.luz} opacity=".5" />}
      <g className="gxr-flota">
        {/* antena */}
        <line x1="60" y1="22" x2="60" y2="10" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round" />
        <circle className="gxr-foco" cx="60" cy="8" r="4.8" fill={c.luz} style={{ filter: `drop-shadow(0 0 4px ${c.luz})` }} />
        {/* orejas */}
        <circle className="gxr-oreja" cx="15" cy="50" r="7" fill="none" stroke={c.luz} strokeWidth="1.5" />
        <circle className="gxr-oreja" cx="105" cy="50" r="7" fill="none" stroke={c.luz} strokeWidth="1.5" style={{ animationDelay: ".7s" }} />
        <rect x="11" y="42" width="10" height="16" rx="5" fill="#64748b" />
        <rect x="99" y="42" width="10" height="16" rx="5" fill="#64748b" />
        {/* cabeza y pantalla */}
        <rect x="18" y="22" width="84" height="58" rx="24" fill={`url(#${id}c)`} />
        <rect x="27" y="32" width="66" height="38" rx="15" fill="#06142a" stroke={c.luz} strokeOpacity=".6" strokeWidth="1.2" />
        {/* ojos (siguen el cursor) */}
        <g className="gxr-ojos" style={{ transform: `translate(${ojo.x}px, ${ojo.y}px)` }}>
          <rect className="gxr-ojo" x="40" y="42" width="11" height="14" rx="5.5" fill={c.ojo} style={{ filter: `drop-shadow(0 0 3px ${c.ojo})` }} />
          <rect className="gxr-ojo" x="69" y="42" width="11" height="14" rx="5.5" fill={c.ojo} style={{ filter: `drop-shadow(0 0 3px ${c.ojo})` }} />
        </g>
        {/* pensando */}
        <g className="gxr-puntos">
          <circle className="gxr-punto" cx="48" cy="50" r="3.4" fill={c.ojo} />
          <circle className="gxr-punto" cx="60" cy="50" r="3.4" fill={c.ojo} style={{ animationDelay: ".2s" }} />
          <circle className="gxr-punto" cx="72" cy="50" r="3.4" fill={c.ojo} style={{ animationDelay: ".4s" }} />
        </g>
        {/* boca */}
        <path className="gxr-sonrisa" d="M52 62 q8 5 16 0" fill="none" stroke={c.ojo} strokeWidth="2.2" strokeLinecap="round" />
        <g className="gxr-barras">
          {[49, 54.5, 60, 65.5, 71].map((x, i) => (
            <rect key={x} className="gxr-barra" x={x} y={57 + Math.abs(2 - i)} width="3" height={12 - Math.abs(2 - i) * 2} rx="1.5" fill={c.ojo} style={{ animationDelay: `${[0, 0.1, 0.2, 0.3, 0.15][i]}s` }} />
          ))}
        </g>
        {cuerpo && (
          <>
            {/* cuello, cuerpo y nucleo hexagonal (el mismo del «Agente activo») */}
            <rect x="52" y="79" width="16" height="6" rx="2" fill="#64748b" />
            <rect x="34" y="84" width="52" height="38" rx="16" fill={`url(#${id}b)`} />
            <path d="M54 95h12l5 8-5 8H54l-5-8z" fill="#06142a" stroke={c.luz} strokeWidth="1.4" />
            <circle className="gxr-nucleo" cx="60" cy="103" r="3.6" fill={c.luz} style={{ filter: `drop-shadow(0 0 4px ${c.luz})` }} />
            {/* brazos */}
            <path d="M34 92 q-12 6 -10 20" fill="none" stroke="#94a3b8" strokeWidth="6" strokeLinecap="round" />
            <g className="gxr-brazo">
              <path d="M86 92 q12 -4 14 -18" fill="none" stroke="#94a3b8" strokeWidth="6" strokeLinecap="round" />
              <circle cx="100" cy="72" r="4.5" fill="#cbd5e1" />
            </g>
          </>
        )}
      </g>
    </svg>
  );
}
