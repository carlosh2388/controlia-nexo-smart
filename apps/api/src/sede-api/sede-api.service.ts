import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, type SedeApiConfig } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { equiposDeAgentes, type DeviceMeta } from "../red/telemetria";
import { CAMPOS_FICHA, GRUPOS, formatoV1, formatoV2, type CampoFicha, type EquipoSiasa, type Tipo } from "./formato-siasa";

/** Configuracion de un equipo en la API de la sede (lo que en api-SIASA esta escrito en el codigo). */
export interface EquipoCfg {
  on?: boolean;
  idV1?: string;
  nombreV1?: string;
  serie?: string;
  nombreV2?: string;
  code?: string;
  vigilante?: boolean;
  ficha?: Partial<Record<CampoFicha, string>>;
}

export interface GuardarApiDto {
  version?: number;
  publicada?: boolean;
  permitirParam?: boolean;
  incluirOffline?: boolean | null;
  responder503?: boolean;
  edadMaxS?: number;
  campos?: string[];
  grupos?: string[];
  equipos?: Record<string, EquipoCfg>;
}

export const SEDE_LOCAL = "local";
const MODO_SEDE = process.env.GRAVIX_MODO === "sede";

type Device = Awaited<ReturnType<typeof equiposDeAgentes>>[number];

interface Clasificado {
  tipo: Tipo;
  n: number | null;
  idV1: string;
  nombreV1: string;
  idV2: string;
  nombreV2: string;
}

const slug = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** PM2130, ION7400 o generador a partir del nombre y el modelo (los mismos nombres que usa api-SIASA). */
function clasificar(d: Device): Clasificado | null {
  const meta = (d.metadata as DeviceMeta | null) ?? {};
  const a = (meta.attributes ?? {}) as Record<string, unknown>;
  const modelo = String(meta.model ?? a.model ?? "");
  const nombre = d.name;
  const numero = (re: RegExp) => {
    const m = re.exec(nombre) ?? /(\d+)\s*$/.exec(nombre);
    return m ? Number(m[1]) : null;
  };
  if (/generador|generator/i.test(`${modelo} ${a.category ?? ""} ${nombre}`)) {
    const legado = /hospital/i.test(nombre) ? "generador_planta_hospital" : /m[oó]dulo/i.test(nombre) ? "generador_modulos" : `generador_${slug(nombre.replace(/generador/i, "")) || "1"}`;
    const n = legado === "generador_planta_hospital" ? 1 : legado === "generador_modulos" ? 2 : numero(/(\d+)/);
    return { tipo: "gen", n, idV1: legado, nombreV1: nombre, idV2: legado, nombreV2: legado };
  }
  if (/PM\s*2130/i.test(nombre) || /2130/.test(modelo)) {
    const n = numero(/PM\s*2130\D*(\d+)/i);
    if (n === null) return null;
    return { tipo: "pm", n, idV1: `pm_2130_${n}`, nombreV1: `PM2130-${n}`, idV2: `pm_2130_${n}`, nombreV2: `PM2130-${n}` };
  }
  if (/ANALIZADOR|ION\s*7400/i.test(nombre) || /7400|ION/i.test(modelo)) {
    const n = numero(/(?:ANALIZADOR|ION\s*7400)\D*(\d+)/i);
    if (n === null) return null;
    return { tipo: "ion", n, idV1: `ion_7400_${n}`, nombreV1: `ION7400-${n}`, idV2: `analizador_${n}`, nombreV2: `ANALIZADOR-${n}` };
  }
  return null;
}

/** Ficha que ya trae el equipo en su configuracion (atributos del agente). */
function fichaBase(d: Device): Partial<Record<CampoFicha, string | number>> {
  const a = (((d.metadata as DeviceMeta | null) ?? {}).attributes ?? {}) as Record<string, unknown>;
  const f: Partial<Record<CampoFicha, string | number>> = {};
  const poner = (k: CampoFicha, ...fuentes: unknown[]) => {
    const v = fuentes.find((x) => x !== undefined && x !== null && x !== "");
    if (typeof v === "string" || typeof v === "number") f[k] = v;
  };
  poner("area", a.area);
  poner("building", a.building);
  poner("floor", a.floor);
  poner("group", a.group);
  poner("room", a.room);
  poner("fase_energy", a.fase_energy, a.phase);
  poner("capacity", a.capacity, a.capacityKva);
  poner("code_inventory", a.code_inventory, a.code);
  return f;
}

@Injectable()
export class SedeApiService {
  constructor(private readonly prisma: PrismaService) {}

  /* -------------------------------------------------------------- equipos */

  private async sedeCentral(sede: string) {
    const s = await this.prisma.redSede.findUnique({ where: { id: sede } });
    if (!s) throw new NotFoundException("La sede no existe");
    return s;
  }

  /** Nombre y equipos Modbus de los agentes de la sede. En un Gravix de sede, todos los de la base. */
  private async equiposDe(sede: string) {
    if (sede === SEDE_LOCAL) {
      return { nombre: process.env.SEDE_NOMBRE ?? "Sede", equipos: await equiposDeAgentes(this.prisma, null) };
    }
    const s = await this.sedeCentral(sede);
    return { nombre: s.nombre, equipos: await equiposDeAgentes(this.prisma, s.agentes) };
  }

  async config(sede: string): Promise<SedeApiConfig> {
    const c = await this.prisma.sedeApiConfig.findUnique({ where: { sede } });
    return (
      c ?? {
        sede,
        version: 1,
        publicada: true,
        permitirParam: true,
        incluirOffline: null,
        responder503: false,
        edadMaxS: 120,
        campos: [...CAMPOS_FICHA],
        grupos: [...GRUPOS],
        equipos: {},
        updatedBy: null,
        updatedAt: new Date(0),
      }
    );
  }

  /**
   * Equipos con su configuracion ya resuelta (valores por omision + lo guardado). Si dos equipos dan el mismo
   * device_id v1 (el mismo medidor leido directo y por el EBO) se publica el directo y el otro queda sin marcar.
   */
  private resolver(equipos: Device[], cfg: SedeApiConfig) {
    const guardado = (cfg.equipos ?? {}) as Record<string, EquipoCfg>;
    const lista = equipos
      .map((d) => ({ d, c: clasificar(d) }))
      .filter((x): x is { d: Device; c: Clasificado } => x.c !== null);
    const directo = (d: Device) => ((((d.metadata as DeviceMeta | null) ?? {}).attributes ?? {}) as Record<string, unknown>).via === "directo";
    const primero = new Map<string, string>();
    for (const { d, c } of [...lista].sort((x, y) => Number(directo(y.d)) - Number(directo(x.d)))) {
      if (!primero.has(c.idV1)) primero.set(c.idV1, d.id);
    }
    return lista.map(({ d, c }) => {
      const g = guardado[d.id] ?? {};
      const meta = (d.metadata as DeviceMeta | null) ?? {};
      const a = (meta.attributes ?? {}) as Record<string, unknown>;
      const lecturas = ((d.state?.readings as Record<string, unknown> | null) ?? {}) as Record<string, unknown>;
      const base = fichaBase(d);
      const ficha = { ...base };
      for (const [k, v] of Object.entries(g.ficha ?? {})) if (v !== undefined && v !== "") ficha[k as CampoFicha] = v;
      const tieneSenales = "s1_commercial_energy_status" in lecturas || "s1_transfer_normal" in lecturas;
      const eq: EquipoSiasa = {
        id: d.id,
        tipo: c.tipo,
        n: c.n,
        idV1: g.idV1?.trim() || c.idV1,
        nombreV1: g.nombreV1?.trim() || c.nombreV1,
        idV2: g.serie?.trim() || c.idV2,
        nombreV2: g.nombreV2?.trim() || c.nombreV2,
        modelo: typeof a.model === "string" ? a.model : "",
        online: d.state?.state === "online",
        ficha,
        code: g.code !== undefined ? g.code.trim() : c.tipo === "pm" ? "" : typeof a.code === "string" ? a.code : "",
        vigilante: c.tipo === "ion" && (g.vigilante ?? (tieneSenales && (c.n === 1 || c.n === 5))),
        lecturas,
      };
      return {
        eq,
        on: g.on ?? primero.get(c.idV1) === d.id,
        d,
        c,
        g,
        base,
        tieneSenales,
        agente: (meta as { agent?: { buildingKey?: string } }).agent?.buildingKey ?? "",
        host: typeof a.host === "string" ? a.host : "",
        via: typeof a.via === "string" ? a.via : "",
      };
    });
  }

  /* -------------------------------------------------------------- respuesta */

  /** Respuesta para afuera: { status, body } con el mismo formato y mensajes que api-SIASA. */
  async respuesta(sede: string, versionPedida?: string, forzar = false) {
    if (!MODO_SEDE && sede !== SEDE_LOCAL) {
      const s = await this.prisma.redSede.findUnique({ where: { id: sede } });
      if (!s) return { status: 404, body: { message: "Sede no encontrada" } };
      if (s.origen === "gravix") return { status: 404, body: { message: `La sede ${s.nombre} tiene su propio Gravix: consulte la API de la sede` } };
    }
    const cfg = await this.config(sede);
    if (!cfg.publicada) return { status: 503, body: { message: "API de la sede pausada" } };
    let version = cfg.version === 2 ? 2 : 1;
    // /modbus-auto-v2 siempre entrega v2 (como en api-SIASA); ?version= solo si la sede lo permite.
    if (forzar) version = versionPedida === "1" ? 1 : 2;
    else if (versionPedida !== undefined && cfg.permitirParam) {
      if (versionPedida === "1" || versionPedida === "2") version = Number(versionPedida);
      else return { status: 400, body: { message: "version debe ser 1 o 2" } };
    }
    const { equipos } = await this.equiposDe(sede);
    const resueltos = this.resolver(equipos, cfg).filter((x) => x.on);
    if (cfg.responder503 && resueltos.length) {
      const ultima = Math.max(...resueltos.map((x) => x.d.state?.updatedAt?.getTime() ?? 0));
      const antiguedad = Math.round((Date.now() - ultima) / 1000);
      if (antiguedad > cfg.edadMaxS) {
        return { status: 503, body: { message: "Datos de la sede no actualizados", error: `sin lectura buena desde hace ${antiguedad} s` } };
      }
    }
    const op = { campos: cfg.campos, grupos: cfg.grupos, incluirOffline: cfg.incluirOffline ?? version === 1 };
    const lista = resueltos.map((x) => x.eq);
    return { status: 200, body: version === 2 ? formatoV2(lista, op) : formatoV1(lista, op), version };
  }

  /** /health: como /api/ebo/modbus-auto/health de api-SIASA, con la antigüedad del dato. */
  async salud(sede: string) {
    const cfg = await this.config(sede);
    const { equipos } = await this.equiposDe(sede);
    const resueltos = this.resolver(equipos, cfg).filter((x) => x.on);
    const ultima = resueltos.length ? Math.max(...resueltos.map((x) => x.d.state?.updatedAt?.getTime() ?? 0)) : 0;
    const antiguedad = ultima ? Math.round((Date.now() - ultima) / 1000) : null;
    return {
      ok: cfg.publicada,
      endpoint: "modbus-auto",
      version_activa: cfg.version,
      publicada: cfg.publicada,
      equipos: resueltos.length,
      en_linea: resueltos.filter((x) => x.eq.online).length,
      ultima_lectura: ultima ? new Date(ultima).toISOString() : null,
      antiguedad_s: antiguedad,
      stale: antiguedad === null || antiguedad > cfg.edadMaxS,
    };
  }

  /* -------------------------------------------------------------- pantalla */

  /** Todo lo que necesita la pestaña "API de la sede". */
  async vista(sede: string) {
    const cfg = await this.config(sede);
    const { nombre, equipos } = await this.equiposDe(sede);
    const resueltos = this.resolver(equipos, cfg);
    const [claves, historial] = await Promise.all([
      this.prisma.sedeApiClave.findMany({ where: { sede }, orderBy: { createdAt: "asc" } }),
      this.prisma.sedeApiCambio.findMany({ where: { sede }, orderBy: { createdAt: "desc" }, take: 30 }),
    ]);
    const orden = { pm: 0, ion: 1, gen: 2 } as const;
    return {
      sede,
      nombre,
      config: {
        version: cfg.version,
        publicada: cfg.publicada,
        permitirParam: cfg.permitirParam,
        incluirOffline: cfg.incluirOffline,
        responder503: cfg.responder503,
        edadMaxS: cfg.edadMaxS,
        campos: cfg.campos,
        grupos: cfg.grupos,
        equipos: cfg.equipos,
        updatedBy: cfg.updatedBy,
        updatedAt: cfg.updatedAt.getTime() ? cfg.updatedAt : null,
      },
      opciones: { campos: CAMPOS_FICHA, grupos: GRUPOS },
      equipos: resueltos
        .sort((x, y) => orden[x.c.tipo] - orden[y.c.tipo] || (x.c.n ?? 999) - (y.c.n ?? 999) || x.d.name.localeCompare(y.d.name))
        .map((x) => ({
          id: x.d.id,
          nombre: x.d.name,
          tipo: x.c.tipo,
          agente: x.agente,
          host: x.host,
          via: x.via,
          online: x.eq.online,
          actualizado: x.d.state?.updatedAt ?? null,
          on: x.on,
          tieneSenales: x.tieneSenales,
          porOmision: { idV1: x.c.idV1, nombreV1: x.c.nombreV1, serie: x.c.idV2, nombreV2: x.c.nombreV2, ficha: x.base },
          valor: { idV1: x.eq.idV1, nombreV1: x.eq.nombreV1, serie: x.eq.idV2, nombreV2: x.eq.nombreV2, code: x.eq.code, vigilante: x.eq.vigilante, ficha: x.eq.ficha },
        })),
      claves: claves.map((k) => ({ id: k.id, nombre: k.nombre, prefijo: k.prefijo, creadaPor: k.creadaPor, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt, revokedAt: k.revokedAt })),
      historial: historial.map((h) => ({ por: h.por, que: h.que, fecha: h.createdAt })),
    };
  }

  /** Vista previa con la configuracion guardada (o con la que se esta editando, si se manda). */
  async vistaPrevia(sede: string, version?: string, borrador?: GuardarApiDto) {
    const guardada = await this.config(sede);
    const cfg = borrador ? { ...guardada, ...this.limpiar(borrador, guardada) } : guardada;
    const { equipos } = await this.equiposDe(sede);
    const v = version === "2" ? 2 : version === "1" ? 1 : cfg.version === 2 ? 2 : 1;
    const lista = this.resolver(equipos, cfg as SedeApiConfig).filter((x) => x.on).map((x) => x.eq);
    const op = { campos: cfg.campos, grupos: cfg.grupos, incluirOffline: cfg.incluirOffline ?? v === 1 };
    if (!cfg.publicada) return { status: 503, version: v, body: { message: "API de la sede pausada" } };
    return { status: 200, version: v, body: v === 2 ? formatoV2(lista, op) : formatoV1(lista, op) };
  }

  private limpiar(dto: GuardarApiDto, actual: SedeApiConfig) {
    const camposOk = new Set<string>(CAMPOS_FICHA);
    const gruposOk = new Set<string>(GRUPOS);
    if (dto.version !== undefined && dto.version !== 1 && dto.version !== 2) throw new BadRequestException("La versión debe ser 1 o 2");
    if (dto.edadMaxS !== undefined && (!Number.isInteger(dto.edadMaxS) || dto.edadMaxS < 15 || dto.edadMaxS > 86_400)) throw new BadRequestException("La antigüedad máxima va de 15 s a 1 día");
    const equipos: Record<string, EquipoCfg> = {};
    const texto = (v: unknown, max = 80) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
    for (const [id, e] of Object.entries(dto.equipos ?? (actual.equipos as Record<string, EquipoCfg>) ?? {})) {
      if (!/^[0-9a-f-]{36}$/i.test(id) || !e || typeof e !== "object") continue;
      const ficha: Partial<Record<CampoFicha, string>> = {};
      for (const [k, v] of Object.entries(e.ficha ?? {})) if (camposOk.has(k) && typeof v === "string" && v.trim()) ficha[k as CampoFicha] = v.trim().slice(0, 120);
      const limpio: EquipoCfg = {};
      if (typeof e.on === "boolean") limpio.on = e.on;
      if (typeof e.vigilante === "boolean") limpio.vigilante = e.vigilante;
      for (const k of ["idV1", "nombreV1", "serie", "nombreV2"] as const) { const t = texto(e[k]); if (t) limpio[k] = t; }
      const code = texto(e.code, 40);
      if (code !== undefined) limpio.code = code;
      if (Object.keys(ficha).length) limpio.ficha = ficha;
      equipos[id] = limpio;
    }
    return {
      version: dto.version ?? actual.version,
      publicada: dto.publicada ?? actual.publicada,
      permitirParam: dto.permitirParam ?? actual.permitirParam,
      incluirOffline: dto.incluirOffline === undefined ? actual.incluirOffline : dto.incluirOffline,
      responder503: dto.responder503 ?? actual.responder503,
      edadMaxS: dto.edadMaxS ?? actual.edadMaxS,
      campos: dto.campos ? dto.campos.filter((c) => camposOk.has(c)) : actual.campos,
      grupos: dto.grupos ? dto.grupos.filter((g) => gruposOk.has(g)) : actual.grupos,
      equipos,
    };
  }

  async guardar(sede: string, dto: GuardarApiDto, por: string) {
    if (sede !== SEDE_LOCAL) await this.sedeCentral(sede);
    const actual = await this.config(sede);
    const nuevo = this.limpiar(dto, actual);
    const cambios: string[] = [];
    if (nuevo.version !== actual.version) cambios.push(`formato v${actual.version} → v${nuevo.version}`);
    if (nuevo.publicada !== actual.publicada) cambios.push(nuevo.publicada ? "API publicada" : "API pausada");
    if (nuevo.permitirParam !== actual.permitirParam) cambios.push(nuevo.permitirParam ? "permite ?version=" : "ya no permite ?version=");
    if (nuevo.incluirOffline !== actual.incluirOffline) cambios.push(`fuera de línea: ${nuevo.incluirOffline === null ? "como api-SIASA" : nuevo.incluirOffline ? "se incluyen" : "no se incluyen"}`);
    if (nuevo.responder503 !== actual.responder503 || nuevo.edadMaxS !== actual.edadMaxS) cambios.push(nuevo.responder503 ? `503 si el dato tiene más de ${nuevo.edadMaxS} s` : "sin 503 por dato viejo");
    if (nuevo.campos.join() !== actual.campos.join()) cambios.push(`campos: ${nuevo.campos.join(", ") || "ninguno"}`);
    if (nuevo.grupos.join() !== actual.grupos.join()) cambios.push(`métricas: ${nuevo.grupos.join(", ") || "ninguna"}`);
    if (JSON.stringify(nuevo.equipos) !== JSON.stringify(actual.equipos)) cambios.push("configuración de equipos");
    if (!cambios.length) return this.vista(sede);
    const datos = { ...nuevo, equipos: nuevo.equipos as Prisma.InputJsonValue, updatedBy: por };
    await this.prisma.$transaction([
      this.prisma.sedeApiConfig.upsert({ where: { sede }, create: { sede, ...datos }, update: datos }),
      this.prisma.sedeApiCambio.create({ data: { sede, por, que: cambios.join(" · ").slice(0, 500) } }),
    ]);
    return this.vista(sede);
  }

  /* -------------------------------------------------------------- claves */

  async crearClave(sede: string, nombre: string, por: string) {
    if (sede !== SEDE_LOCAL) await this.sedeCentral(sede);
    const n = (nombre ?? "").trim().slice(0, 60);
    if (!n) throw new BadRequestException("Escriba para qué sistema es la clave");
    const clave = `sk_${slug(sede).slice(0, 12) || "sede"}_${randomBytes(24).toString("hex")}`;
    const fila = await this.prisma.sedeApiClave.create({
      data: { sede, nombre: n, prefijo: clave.slice(0, clave.indexOf("_", 3) + 7), keyHash: createHash("sha256").update(clave).digest("hex"), creadaPor: por },
    });
    await this.prisma.sedeApiCambio.create({ data: { sede, por, que: `clave nueva «${n}» (${fila.prefijo}…)` } });
    return { id: fila.id, nombre: fila.nombre, prefijo: fila.prefijo, clave };
  }

  async revocarClave(sede: string, id: string, por: string) {
    const k = await this.prisma.sedeApiClave.findFirst({ where: { id, sede } });
    if (!k) throw new NotFoundException("La clave no existe");
    if (!k.revokedAt) {
      await this.prisma.sedeApiClave.update({ where: { id }, data: { revokedAt: new Date() } });
      await this.prisma.sedeApiCambio.create({ data: { sede, por, que: `clave revocada «${k.nombre}» (${k.prefijo}…)` } });
    }
    return { ok: true };
  }

  /** true si la clave es de esta sede y no esta revocada. */
  async claveValida(sede: string, raw: string) {
    const k = await this.prisma.sedeApiClave.findUnique({ where: { keyHash: createHash("sha256").update(raw).digest("hex") } });
    if (!k || k.revokedAt || k.sede !== sede) return false;
    this.prisma.sedeApiClave.update({ where: { id: k.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
    return true;
  }
}
