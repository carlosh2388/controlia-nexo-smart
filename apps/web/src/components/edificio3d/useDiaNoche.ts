import { useEffect, useState } from "react";

export type ModoLuz = "auto" | "dia" | "noche";

/** Horario del modo automatico: de dia entre estas horas, de noche fuera de ellas (hora local del navegador). */
export const HORA_DIA = 6;
export const HORA_NOCHE = 18;

const CLAVE = "edificio3d.modoLuz";

function leer(): ModoLuz {
  try {
    const v = localStorage.getItem(CLAVE);
    if (v === "dia" || v === "noche" || v === "auto") return v;
  } catch {
    /* sin almacenamiento: queda en automatico */
  }
  return "auto";
}

/**
 * Dia/noche de la escena 3D. En "auto" sigue el horario (06:00-18:00 dia); el usuario puede fijarlo
 * a mano en dia o noche y queda recordado en este navegador.
 */
export function useDiaNoche() {
  const [modo, setModoState] = useState<ModoLuz>(leer);
  const [ahora, setAhora] = useState(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const h = ahora.getHours();
  const nocheAuto = h < HORA_DIA || h >= HORA_NOCHE;
  const noche = modo === "auto" ? nocheAuto : modo === "noche";

  function setModo(m: ModoLuz) {
    setModoState(m);
    try {
      localStorage.setItem(CLAVE, m);
    } catch {
      /* sin almacenamiento */
    }
  }

  return { modo, setModo, noche, nocheAuto };
}
