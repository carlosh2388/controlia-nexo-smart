/**
 * Respuesta de la API de la sede con el mismo formato que api-SIASA:
 *  - v1 = formatModbusAutoPayload   (GET /api/ebo/modbus-auto con MODBUS_AUTO_ACTIVE_VERSION=1)
 *  - v2 = formatModbusAutoV2Payload (GET /api/ebo/modbus-auto-v2)
 * Las claves de las metricas son las mismas del perfil EBO (las que guarda el Agente Go directo). Lo que en
 * api-SIASA esta escrito a mano en el codigo de cada sede (numero de serie, nombre v2, codigo HES, vigilantes)
 * aqui viene de la configuracion de cada equipo (pestaña "API de la sede").
 */

export type Valor = { value: number; unit: string };
export type Metricas = Record<string, Valor>;

/** Campos de la ficha que entrega api-SIASA. */
export const CAMPOS_FICHA = ["area", "building", "floor", "group", "room", "fase_energy", "capacity", "code_inventory"] as const;
export type CampoFicha = (typeof CAMPOS_FICHA)[number];

/** Grupos de metricas que se pueden quitar de la respuesta. */
export const GRUPOS = ["voltaje", "corriente", "frecuencia", "potencia", "demanda", "factor_potencia", "thd", "flicker", "generador", "armonicos"] as const;
export type Grupo = (typeof GRUPOS)[number];

export function grupoDe(k: string): Grupo {
  if (/harmonic|^harm_/.test(k)) return "armonicos";
  if (/demand_total|peak_demand/.test(k)) return "demanda";
  if (/power_factor|pf_lagging/.test(k)) return "factor_potencia";
  if (/^thd_/.test(k)) return "thd";
  if (/flicker/.test(k)) return "flicker";
  if (/frequency/.test(k)) return "frecuencia";
  if (/^voltage_|battery_voltage/.test(k)) return "voltaje";
  if (/^current_/.test(k)) return "corriente";
  if (/^active_power|^apparent_power|^gen_kw|^gen_kva/.test(k)) return "potencia";
  return "generador";
}

/** PM2130: LEGACY_PM2130_FIELDS / PM2130_SEDES_POINTS de lectura_Ebo(_v2).js. */
export const METRICAS_PM = ["voltage_a_n", "voltage_b_n", "voltage_c_n", "voltage_a_b", "voltage_b_c", "voltage_c_a", "current_a", "current_b", "current_c", "frequency", "demand_total"];

/** ION7400: LEGACY_ION7400_FIELDS (sin las señales de transferencia). */
export const METRICAS_ION = [
  "active_power_a", "active_power_b", "active_power_c", "active_power_total",
  "apparent_power_a", "apparent_power_b", "apparent_power_c",
  "apparent_power_del_a_peak_demand", "apparent_power_del_b_peak_demand", "apparent_power_del_c_peak_demand",
  "apparent_power_total", "apparent_power_total_peak_demand",
  "current_a", "current_b", "current_c",
  "power_factor_total", "frequency", "power_factor_a", "power_factor_b", "power_factor_c",
  "short_term_flicker_pst_a_n", "short_term_flicker_pst_b_n", "short_term_flicker_pst_c_n",
  "thd_current_a_high", "thd_current_b_high", "thd_current_c_high",
  "thd_voltage_v1_high", "thd_voltage_v2_high", "thd_voltage_v3_high",
  "voltage_a_b", "voltage_a_n", "voltage_b_c", "voltage_b_n", "voltage_c_a", "voltage_c_n",
];

/** Generador: GENERADOR_PLANTA_HOSPITAL_FIELDS de lectura_Ebo_v2.js. */
export const METRICAS_GEN = [
  "gen_kva_a_metering", "gen_kva_b_metering", "gen_kva_c_metering", "gen_kva_total_metering",
  "gen_kw_a_metering", "gen_kw_b_metering", "gen_kw_c_metering", "gen_kw_total_metering",
  "power_factor_metering", "gen_pf_lagging", "gen_frequency_metering", "bus_frequency_metering",
  "active_speed_source", "engine_speed_metering", "engine_load_metering", "coolant_temp_metering",
  "oil_pressure_metering", "battery_voltage_metering", "fuel_level_metering",
];

/** Unidad tal como la escribe api-SIASA. */
export function unidadSiasa(k: string): string {
  if (/_harmonic_\d{2}$/.test(k)) return "%";
  if (/transition_count/.test(k)) return "count";
  if (/energy_status|transfer_|gen_pf_lagging|active_speed_source/.test(k)) return "state";
  if (/^thd_|engine_load|fuel_level/.test(k)) return "%";
  if (/power_factor/.test(k)) return "pf";
  if (/flicker/.test(k)) return "Pst";
  if (/frequency/.test(k)) return "Hz";
  if (/^apparent_power|gen_kva/.test(k)) return "kVA";
  if (/^active_power|demand_total|gen_kw/.test(k)) return "kW";
  if (/^voltage_|battery_voltage/.test(k)) return "V";
  if (/^current_/.test(k)) return "A";
  if (/engine_speed/.test(k)) return "RPM";
  if (/coolant_temp/.test(k)) return "C";
  if (/oil_pressure/.test(k)) return "psi";
  return "";
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export type Tipo = "pm" | "ion" | "gen";

/** Equipo ya resuelto (lecturas + configuracion) que recibe el formateador. */
export interface EquipoSiasa {
  id: string;
  tipo: Tipo;
  /** Numero del equipo (PM2130-3 → 3). */
  n: number | null;
  idV1: string;
  nombreV1: string;
  idV2: string;
  nombreV2: string;
  modelo: string;
  online: boolean;
  /** Ficha completa (antes de filtrar por los campos elegidos). */
  ficha: Partial<Record<CampoFicha, string | number>>;
  code: string;
  vigilante: boolean;
  lecturas: Record<string, unknown>;
}

export interface OpcionesFormato {
  campos: string[];
  grupos: string[];
  incluirOffline: boolean;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);

function metricas(eq: EquipoSiasa, lista: string[], grupos: Set<string>): Metricas {
  const o: Metricas = {};
  for (const k of lista) {
    if (!grupos.has(grupoDe(k))) continue;
    const v = num(eq.lecturas[k]);
    o[k] = { value: v === undefined ? 0 : r2(v), unit: unidadSiasa(k) };
  }
  return o;
}

function ficha(eq: EquipoSiasa, campos: Set<string>, orden: readonly string[]) {
  const t: Record<string, string | number> = {};
  for (const k of orden) {
    const v = eq.ficha[k as CampoFicha];
    if (campos.has(k) && v !== undefined && v !== "") t[k] = v;
  }
  return t;
}

/** api-SIASA: senalTransferenciaPublicada → true / false / null (no viene). */
function senal(l: Record<string, unknown>, ...claves: string[]): boolean | null {
  for (const k of claves) {
    if (!(k in l)) continue;
    const v = l[k];
    if (typeof v === "boolean") return v;
    const n = num(v);
    if (n !== undefined) return n === 1;
    const t = String(v ?? "").trim().toLowerCase();
    return t === "true" || t === "on";
  }
  return null;
}
const SENAL_NORMAL = ["s1_transfer_normal", "s1_commercial_energy_status", "s1_commercial_power_status"];
const SENAL_GENERADOR = ["s2_transfer_generator", "s2_generator_energy_status", "s2_generator_power_status"];

/** Ultimo estado de transferencia de cada ION (api-SIASA: ionTransferLastStateByDevice). */
const ultimoEstado = new Map<string, "comercial" | "generador">();

/* ======================================================================== v1 */
export function formatoV1(equipos: EquipoSiasa[], op: OpcionesFormato) {
  const campos = new Set(op.campos);
  const grupos = new Set(op.grupos);
  const orden = ["area", "building", "floor", "group", "room", "fase_energy", "capacity", "code_inventory"];
  const lista = equipos.filter((e) => (e.tipo === "pm" || e.tipo === "ion") && (op.incluirOffline || e.online));
  const devices = lista.map((e) => {
    const tags = ficha(e, campos, orden);
    if (e.tipo === "pm") {
      return { device_id: e.idV1, name: e.nombreV1, type: "pm", model: "2130", online: String(e.online), ...tags, metrics: metricas(e, METRICAS_PM, grupos) };
    }
    // ION: comercial o generador segun la señal de transferencia; el grupo que no esta activo va en cero.
    const base = metricas(e, METRICAS_ION, grupos);
    const normal = senal(e.lecturas, ...SENAL_NORMAL);
    const gen = senal(e.lecturas, ...SENAL_GENERADOR);
    const hayDato = Object.values(base).some((m) => m.value !== 0);
    let estado: "comercial" | "generador" | null = null;
    if (normal && !gen) estado = "comercial";
    else if (!normal && gen) estado = "generador";
    else if (normal && gen) estado = ultimoEstado.get(e.id) ?? null;
    // Sin señal de transferencia (o las dos en falso) pero con medicion: comercial (regla de Escuintla en api-SIASA).
    else if (!normal && !gen && hayDato) estado = "comercial";
    if (estado) ultimoEstado.set(e.id, estado);
    const cero = (m: Metricas) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...v, value: 0 }]));
    const metrics = { comercial: estado === "comercial" ? base : cero(base), generador: estado === "generador" ? base : cero(base) };
    // Sin transferencia (las dos señales en falso) y todo en cero: se entrega como fuera de linea.
    const sinTransferencia = normal === false && gen === false && !hayDato;
    return { device_id: e.idV1, name: e.nombreV1, type: "ion", model: "7400", online: String(e.online && !sinTransferencia), ...tags, metrics };
  });
  // Primero los PM2130 y despues los ION7400, cada grupo por su numero.
  const n = (d: { device_id: string }) => Number(/(\d+)$/.exec(d.device_id)?.[1] ?? 0);
  devices.sort((a, b) => {
    const ia = a.type === "ion", ib = b.type === "ion";
    if (ia !== ib) return ia ? 1 : -1;
    return n(a) - n(b) || a.device_id.localeCompare(b.device_id);
  });
  return { devices };
}

/* ======================================================================== v2 */
function armonicos(l: Record<string, unknown>): Metricas {
  // Agente: harm_<v|i>_<a|b|c>_<NN> en V o A. api-SIASA v2: <voltage_a_n|current_a>_harmonic_<NN> en % de la fundamental.
  const o: Metricas = {};
  const canales: [string, string][] = [["v_a", "voltage_a_n"], ["v_b", "voltage_b_n"], ["v_c", "voltage_c_n"], ["i_a", "current_a"], ["i_b", "current_b"], ["i_c", "current_c"]];
  for (const [c, nombre] of canales) {
    const h1 = num(l[`harm_${c}_01`]);
    if (h1 === undefined) continue;
    for (let h = 1; h <= 63; h++) {
      const nn = String(h).padStart(2, "0");
      const v = num(l[`harm_${c}_${nn}`]);
      if (v === undefined) continue;
      o[`${nombre}_harmonic_${nn}`] = { value: h1 > 0 ? r2((v / h1) * 100) : 0, unit: "%" };
    }
  }
  return o;
}

export function formatoV2(equipos: EquipoSiasa[], op: OpcionesFormato) {
  const campos = new Set(op.campos);
  const grupos = new Set(op.grupos);
  const ordenTags = ["area", "building", "floor", "group", "room", "fase_energy", "code_inventory"];
  const lista = equipos.filter((e) => op.incluirOffline || e.online);
  type Dev = Record<string, unknown> & { device_id: string };
  const salida: { orden: number[]; d: Dev }[] = [];
  for (const e of lista) {
    const online = String(e.online);
    if (e.tipo === "ion") {
      const tags = ficha(e, campos, [...ordenTags, "capacity"]);
      const d: Dev = { device_id: e.idV2, name: e.nombreV2, type: "energy_analyzer", model: "ION7400", online, ...tags, ...(e.code ? { code: e.code } : {}), metrics: { comercial: metricas(e, METRICAS_ION, grupos) } };
      if (grupos.has("armonicos")) d.metrics_harmonic = armonicos(e.lecturas);
      salida.push({ orden: [1, e.n ?? 999, 0], d });
      if (e.vigilante) {
        const vt = ficha(e, campos, ["area", "building", "floor", "group", "room"]);
        const est = (...k: string[]) => (senal(e.lecturas, ...k) ? 1 : 0);
        const cnt = (...k: string[]) => { for (const x of k) { const v = num(e.lecturas[x]); if (v !== undefined) return v; } return 0; };
        const id = `vigilante_analizador-${e.n ?? e.idV1.replace(/\D+/g, "")}`;
        salida.push({
          orden: [1, e.n ?? 999, 1],
          d: {
            device_id: id, name: id, type: "vigilant", model: "GRV8-10", online, ...vt, ...(e.code ? { code: e.code } : {}),
            metrics: {
              s1_commercial_energy_status: { value: est("s1_commercial_energy_status", "s1_commercial_power_status", "s1_transfer_normal"), unit: "state" },
              s2_generator_energy_status: { value: est("s2_generator_energy_status", "s2_generator_power_status", "s2_transfer_generator"), unit: "state" },
              s1_commercial_transition_count: { value: cnt("s1_commercial_transition_count", "s2_generator_s1_commercial_transition_count"), unit: "count" },
              s2_generator_transition_count: { value: cnt("s2_generator_transition_count"), unit: "count" },
            },
          },
        });
      }
    } else if (e.tipo === "pm") {
      const tags = ficha(e, campos, ordenTags);
      salida.push({ orden: [0, e.n ?? 999, 0], d: { device_id: e.idV2, name: e.nombreV2, type: "power_meter", model: "2130", online, ...tags, ...(e.code ? { code: e.code } : {}), metrics: metricas(e, METRICAS_PM, grupos) } });
    } else {
      const tags = ficha(e, campos, ordenTags.filter((k) => k !== "code_inventory"));
      salida.push({ orden: [2, e.n ?? 999, 0], d: { device_id: e.idV2, name: e.nombreV2, type: "electric_generator", model: e.modelo, online, ...tags, ...(e.code ? { code: e.code } : {}), metrics: metricas(e, METRICAS_GEN, grupos) } });
    }
  }
  salida.sort((a, b) => a.orden[0] - b.orden[0] || a.orden[1] - b.orden[1] || a.orden[2] - b.orden[2] || a.d.device_id.localeCompare(b.d.device_id));
  return { devices: salida.map((x) => x.d) };
}
