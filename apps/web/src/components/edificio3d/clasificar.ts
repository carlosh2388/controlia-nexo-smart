import type { Area } from "../../api/areas";

/** Un dispositivo tal como viene dentro de un area (GET /areas). */
export type Equipo = Area["devices"][number];

export type TipoEquipo = "luz" | "privacidad" | "aire" | "sensor";

/** Es "privacidad" (tinte/vidrio) si el nombre del switch lo sugiere; el resto se trata como iluminacion normal. */
export function isPrivacyDevice(name: string) {
  return /privacidad/i.test(name);
}

export function isClimateDevice(device: Equipo) {
  const normalized = device.name.replace(/[_-]+/g, " ");
  return device.kind === "climate" || /\b(a\/?c|ac|hvac)\b|aire|clima|climat/i.test(normalized);
}

/**
 * El film inteligente (PDLC) se vuelve TRANSPARENTE cuando recibe corriente: Home Assistant reporta "on"
 * con el vidrio claro y "off" con el vidrio opaco. Para el usuario "activar la privacidad" = vidrio opaco,
 * asi que la privacidad esta activa cuando el switch esta apagado.
 */
export function privacidadActiva(device: Equipo, encendido: (d: Equipo) => boolean) {
  return !encendido(device);
}

export function tipoDe(device: Equipo): TipoEquipo {
  if (device.kind === "sensor") return "sensor";
  if (isClimateDevice(device)) return "aire";
  if (isPrivacyDevice(device.name)) return "privacidad";
  return "luz";
}

export interface EquiposArea {
  luces: Equipo[];
  privacidad: Equipo[];
  aires: Equipo[];
  sensores: Equipo[];
}

export function equiposDe(area: Area): EquiposArea {
  const r: EquiposArea = { luces: [], privacidad: [], aires: [], sensores: [] };
  for (const d of area.devices) {
    const t = tipoDe(d);
    if (t === "luz") r.luces.push(d);
    else if (t === "privacidad") r.privacidad.push(d);
    else if (t === "aire") r.aires.push(d);
    else r.sensores.push(d);
  }
  return r;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function promedio(vals: (number | undefined)[]): number | undefined {
  const ok = vals.filter((v): v is number => v !== undefined);
  return ok.length ? ok.reduce((s, v) => s + v, 0) / ok.length : undefined;
}

/** Ambiente del area: promedio de sus sensores; si no hay sensor, la temperatura que mide el aire. */
export function ambienteDe(area: Area) {
  const { sensores, aires } = equiposDe(area);
  const temp =
    promedio(sensores.map((s) => num(s.state?.readings?.temperature))) ??
    promedio(aires.map((a) => num(a.state?.readings?.roomTemp)));
  return {
    temp,
    hum: promedio(sensores.map((s) => num(s.state?.readings?.humidity))),
    co2: promedio(sensores.map((s) => num(s.state?.readings?.co2))),
  };
}

/** Umbral de CO2 a partir del cual el area se marca en rojo (mismo criterio visual que los sensores LEO-S592). */
export const CO2_ALTO = 1200;

export function fmt(n: number | undefined, dec = 1) {
  return n === undefined ? "—" : n.toFixed(dec).replace(".", ",");
}
