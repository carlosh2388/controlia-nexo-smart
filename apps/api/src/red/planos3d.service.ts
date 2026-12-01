import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

/** Escuintla usa el plano integrado del visor (con modulos, areas y posiciones del PDF de SIASA). */
const SEDE_INTEGRADA = "escuintla";
const TIPOS = new Set(["image/webp", "image/png", "image/jpeg"]);
const MAX_MUROS = 30_000;
const MAX_MUEBLES = 10_000;

type Rect = [number, number, number, number];

export interface DatosPlano3d {
  plan: { w: number; h: number; modo: string; caja: Rect; muros: Rect[]; muebles: Rect[] };
  /** Metros por pixel de la imagen guardada. */
  mpp: number;
}

const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const rect = (v: unknown): v is Rect => Array.isArray(v) && v.length === 4 && v.every(num);

/** Valida lo que manda el visor; no acepta nada que no sea numeros donde van numeros. */
export function validarDatos(raw: unknown): DatosPlano3d {
  const d = raw as { plan?: Record<string, unknown>; mpp?: unknown } | null;
  const p = d?.plan;
  if (!p || typeof p !== "object") throw new BadRequestException("Falta el plano (paredes detectadas)");
  if (!num(d.mpp) || (d.mpp as number) <= 0.001 || (d.mpp as number) > 5) throw new BadRequestException("Escala del plano invalida");
  if (!num(p.w) || !num(p.h) || (p.w as number) < 10 || (p.h as number) < 10 || (p.w as number) > 8000 || (p.h as number) > 8000) {
    throw new BadRequestException("Tamano del plano invalido");
  }
  if (!rect(p.caja)) throw new BadRequestException("Recuadro del plano invalido");
  const muros = Array.isArray(p.muros) ? p.muros : null;
  const muebles = Array.isArray(p.muebles) ? p.muebles : [];
  if (!muros || muros.length < 4 || muros.length > MAX_MUROS || !muros.every(rect)) throw new BadRequestException("Paredes del plano invalidas");
  if (muebles.length > MAX_MUEBLES || !muebles.every(rect)) throw new BadRequestException("Mobiliario del plano invalido");
  const r = (x: Rect): Rect => x.map((v) => Math.round(v * 10) / 10) as Rect;
  return {
    plan: { w: p.w as number, h: p.h as number, modo: String(p.modo ?? "render").slice(0, 20), caja: r(p.caja), muros: muros.map(r), muebles: muebles.map(r) },
    mpp: d.mpp as number,
  };
}

/**
 * Planos 3D de las sedes (Sedes en 3D del centro de mando). Se guardan en PostgreSQL (imagen y
 * paredes), asi entran en el respaldo de la base. Cada guardado es una version nueva y se puede
 * volver a cualquier version anterior.
 */
@Injectable()
export class Planos3dService {
  constructor(private readonly prisma: PrismaService) {}

  /** Sedes con plano guardado: su version vigente. */
  async listar() {
    const filas = await this.prisma.$queryRaw<{ sede: string; version: number; nombre: string; usuario: string; actualizado: Date; versiones: bigint }[]>`
      SELECT DISTINCT ON (sede) sede, version, nombre, usuario, "createdAt" AS actualizado,
        count(*) OVER (PARTITION BY sede) AS versiones
      FROM planos_sede ORDER BY sede, version DESC`;
    return filas.map((f) => ({ ...f, versiones: Number(f.versiones), actualizado: f.actualizado.toISOString() }));
  }

  async ver(sede: string, version?: number) {
    const fila = await this.buscar(sede, version);
    const versiones = await this.prisma.planoSede.findMany({
      where: { sede },
      select: { version: true, nombre: true, usuario: true, createdAt: true },
      orderBy: { version: "desc" },
    });
    return {
      sede,
      version: fila.version,
      nombre: fila.nombre,
      usuario: fila.usuario,
      actualizado: fila.createdAt.toISOString(),
      datos: fila.datos,
      versiones: versiones.map((v) => ({ version: v.version, nombre: v.nombre, usuario: v.usuario, actualizado: v.createdAt.toISOString() })),
    };
  }

  async imagen(sede: string, version?: number) {
    const fila = await this.buscar(sede, version, true);
    return { tipo: fila.tipoImagen, datos: Buffer.from(fila.imagen) };
  }

  async guardar(sede: string, nombre: string, datosRaw: unknown, imagen: Buffer, tipo: string, usuario: string) {
    await this.sedeValida(sede);
    if (!TIPOS.has(tipo)) throw new BadRequestException("La imagen del plano debe ser WEBP, PNG o JPG");
    if (imagen.length < 100) throw new BadRequestException("La imagen del plano esta vacia");
    const datos = validarDatos(datosRaw);
    const limpio = nombre.trim().slice(0, 80) || "Plano";
    // Reintenta si dos administradores guardan a la vez (choque de numero de version).
    for (let intento = 0; intento < 3; intento++) {
      const ultima = await this.prisma.planoSede.aggregate({ where: { sede }, _max: { version: true } });
      const version = (ultima._max.version ?? 0) + 1;
      try {
        await this.prisma.planoSede.create({
          data: { sede, version, nombre: limpio, datos: datos as unknown as Prisma.InputJsonValue, imagen, tipoImagen: tipo, usuario },
        });
        return { sede, version, nombre: limpio };
      } catch (err) {
        if ((err as { code?: string }).code !== "P2002") throw err;
      }
    }
    throw new BadRequestException("Otro usuario guardo un plano de esta sede al mismo tiempo; intente de nuevo");
  }

  /** Vuelve a una version anterior: se copia como version nueva (el historial no se pierde). */
  async restaurar(sede: string, version: number, usuario: string) {
    const fila = await this.buscar(sede, version, true);
    return this.guardar(sede, fila.nombre, fila.datos, Buffer.from(fila.imagen), fila.tipoImagen, usuario);
  }

  async borrar(sede: string) {
    const r = await this.prisma.planoSede.deleteMany({ where: { sede } });
    if (!r.count) throw new NotFoundException("Esta sede no tiene plano guardado");
    return { sede, versionesBorradas: r.count };
  }

  private async buscar(sede: string, version?: number, conImagen = false) {
    const fila = await this.prisma.planoSede.findFirst({
      where: { sede, ...(version ? { version } : {}) },
      orderBy: { version: "desc" },
      select: { version: true, nombre: true, usuario: true, createdAt: true, datos: true, tipoImagen: true, imagen: conImagen },
    });
    if (!fila) throw new NotFoundException(version ? `La sede no tiene la version ${version} del plano` : "Esta sede no tiene plano guardado");
    return fila;
  }

  private async sedeValida(sede: string) {
    if (sede === SEDE_INTEGRADA) throw new BadRequestException("Escuintla usa su plano integrado; no se reemplaza desde aqui");
    const existe = await this.prisma.redSede.findUnique({ where: { id: sede }, select: { id: true } });
    if (!existe) throw new NotFoundException("La sede no existe en la red");
  }
}
