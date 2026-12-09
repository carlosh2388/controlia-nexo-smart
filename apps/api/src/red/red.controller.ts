import { BadRequestException, Body, Controller, Delete, Get, Header, Param, ParseIntPipe, Patch, Post, Put, Query, Req, Res, UseGuards, Version } from "@nestjs/common";
import { Role } from "@prisma/client";
import type { FastifyReply, FastifyRequest } from "fastify";
import { Planos3dService } from "./planos3d.service";
import { AuthGuard } from "../auth/guards/auth.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import type { AuthenticatedUser } from "../auth/auth.types";
import { RedService } from "./red.service";
import type { GuardarApiDto } from "../sede-api/sede-api.service";
import { AlarmasDto, GrupoDto, PlanoPuntoDto, PlanoPuntosDto, ProbarGravixDto, SedeDto } from "./dto/red.dto";

const HUMANS = [Role.admin, Role.operator, Role.viewer];

/** Red del centro de mando: grupos por fase (Telemetria 1, 2, 3) y sedes nuevas leidas por Agentes Go. */
@Controller("red")
@UseGuards(AuthGuard, RolesGuard)
export class RedController {
  constructor(
    private readonly red: RedService,
    private readonly planos: Planos3dService,
  ) {}

  @Version("1")
  @Roles(...HUMANS)
  @Get()
  listar() {
    return this.red.listar();
  }

  @Version("1")
  @Roles(Role.admin)
  @Post("grupos")
  crearGrupo(@Body() dto: GrupoDto) {
    return this.red.crearGrupo(dto);
  }

  @Version("1")
  @Roles(Role.admin)
  @Patch("grupos/:id")
  editarGrupo(@Param("id") id: string, @Body() dto: GrupoDto) {
    return this.red.editarGrupo(id, dto);
  }

  @Version("1")
  @Roles(Role.admin)
  @Delete("grupos/:id")
  borrarGrupo(@Param("id") id: string) {
    return this.red.borrarGrupo(id);
  }

  @Version("1")
  @Roles(Role.admin)
  @Put("sedes/:id")
  guardarSede(@Param("id") id: string, @Body() dto: SedeDto) {
    return this.red.guardarSede(id, dto);
  }

  @Version("1")
  @Roles(Role.admin)
  @Delete("sedes/:id")
  borrarSede(@Param("id") id: string) {
    return this.red.borrarSede(id);
  }

  /** Modulo "Alarmas y correos": de donde lee el centro las alarmas de la sede y la configuracion de su Gravix. */
  @Version("1")
  @Roles(Role.admin)
  @Get("sedes/:id/alarmas")
  alarmas(@Param("id") id: string) {
    return this.red.alarmas(id);
  }

  @Version("1")
  @Roles(Role.admin)
  @Put("sedes/:id/alarmas")
  guardarAlarmas(@Param("id") id: string, @Body() dto: AlarmasDto, @CurrentUser() user: AuthenticatedUser) {
    return this.red.guardarAlarmas(id, dto, user.username);
  }

  @Version("1")
  @Roles(Role.admin)
  @Post("sedes/:id/alarmas/prueba")
  correoPrueba(@Param("id") id: string, @Body() body: { dispositivo?: string }, @CurrentUser() user: AuthenticatedUser) {
    return this.red.correoPrueba(id, user.username, body?.dispositivo);
  }

  /** HTML de un correo del Gravix de la sede ("vista-previa" = correo simulado con datos reales). */
  @Version("1")
  @Roles(Role.admin)
  @Get("sedes/:id/alarmas/correos/:correoId")
  @Header("Content-Type", "text/html; charset=utf-8")
  correoHtml(@Param("id") id: string, @Param("correoId") correoId: string) {
    return this.red.correoHtml(id, correoId);
  }

  /** Prueba la conexion con un Gravix de sede (direccion + clave de consulta) antes de guardarlo. */
  @Version("1")
  @Roles(Role.admin)
  @Post("gravix/probar")
  probarGravix(@Body() dto: ProbarGravixDto) {
    return this.red.probarGravix(dto);
  }

  /** Vista 3D: lugar de cada equipo en el plano y norte real. Lo edita un administrador. */
  @Version("1")
  @Roles(...HUMANS)
  @Get("sedes/:id/plano")
  plano(@Param("id") id: string) {
    return this.red.plano(id);
  }

  @Version("1")
  @Roles(Role.admin)
  @Put("sedes/:id/plano")
  guardarPunto(@Param("id") id: string, @Body() dto: PlanoPuntoDto, @CurrentUser() user: AuthenticatedUser) {
    return this.red.guardarPunto(id, dto, user.username);
  }

  /** Varias posiciones de una vez (ej. leidas del PDF de ubicacion de sensores de la sede). */
  @Version("1")
  @Roles(Role.admin)
  @Put("sedes/:id/plano/puntos")
  guardarPuntos(@Param("id") id: string, @Body() dto: PlanoPuntosDto, @CurrentUser() user: AuthenticatedUser) {
    return this.red.guardarPuntos(id, dto, user.username);
  }

  /* ---------- Planos 3D por sede (imagen + paredes, con versiones) ---------- */

  @Version("1")
  @Roles(...HUMANS)
  @Get("planos-3d")
  planos3d() {
    return this.planos.listar();
  }

  @Version("1")
  @Roles(...HUMANS)
  @Get("sedes/:id/plano-3d")
  plano3d(@Param("id") id: string, @Query("version") version?: string) {
    return this.planos.ver(id, version ? Number(version) || undefined : undefined);
  }

  @Version("1")
  @Roles(...HUMANS)
  @Get("sedes/:id/plano-3d/imagen")
  async plano3dImagen(@Param("id") id: string, @Res() res: FastifyReply, @Query("version") version?: string) {
    const img = await this.planos.imagen(id, version ? Number(version) || undefined : undefined);
    return res.header("Content-Type", img.tipo).header("Cache-Control", "private, max-age=300").send(img.datos);
  }

  /** multipart: "imagen" (WEBP/PNG/JPG, max 8 MB), "datos" (JSON con paredes y escala), "nombre". */
  @Version("1")
  @Roles(Role.admin)
  @Post("sedes/:id/plano-3d")
  async guardarPlano3d(@Param("id") id: string, @Req() req: FastifyRequest, @CurrentUser() user: AuthenticatedUser) {
    let imagen: Buffer | null = null;
    let tipo = "";
    let datos: unknown = null;
    let nombre = "";
    for await (const parte of req.parts()) {
      if (parte.type === "file") {
        if (parte.fieldname !== "imagen") {
          await parte.toBuffer();
          continue;
        }
        imagen = await parte.toBuffer();
        tipo = parte.mimetype;
      } else if (parte.fieldname === "datos") {
        try {
          datos = JSON.parse(String(parte.value));
        } catch {
          throw new BadRequestException("Los datos del plano no son JSON valido");
        }
      } else if (parte.fieldname === "nombre") {
        nombre = String(parte.value ?? "");
      }
    }
    if (!imagen) throw new BadRequestException('Falta la imagen del plano (campo "imagen")');
    return this.planos.guardar(id, nombre, datos, imagen, tipo, user.username);
  }

  @Version("1")
  @Roles(Role.admin)
  @Post("sedes/:id/plano-3d/:version/restaurar")
  restaurarPlano3d(@Param("id") id: string, @Param("version", ParseIntPipe) version: number, @CurrentUser() user: AuthenticatedUser) {
    return this.planos.restaurar(id, version, user.username);
  }

  @Version("1")
  @Roles(Role.admin)
  @Delete("sedes/:id/plano-3d")
  borrarPlano3d(@Param("id") id: string) {
    return this.planos.borrar(id);
  }

  /** Respuesta de la sede en el formato v1 de Telemetria 1 (devices con su ficha y metricas). */
  @Version("1")
  @Roles(...HUMANS)
  @Get("sedes/:id/telemetria")
  telemetria(@Param("id") id: string) {
    return this.red.telemetria(id);
  }
  /* ---------- API de la sede: JSON v1 / v2 para sistemas de afuera (solo administradores) ---------- */
  @Version("1")
  @Roles(Role.admin)
  @Get("sedes/:id/api")
  apiVista(@Param("id") id: string) {
    return this.red.apiVista(id);
  }

  @Version("1")
  @Roles(Role.admin)
  @Put("sedes/:id/api")
  apiGuardar(@Param("id") id: string, @Body() body: GuardarApiDto, @CurrentUser() user: AuthenticatedUser) {
    return this.red.apiGuardar(id, body, user.username);
  }

  @Version("1")
  @Roles(Role.admin)
  @Post("sedes/:id/api/vista-previa")
  apiVistaPrevia(@Param("id") id: string, @Query("version") version: string | undefined, @Body() body: { borrador?: GuardarApiDto }) {
    return this.red.apiVistaPrevia(id, version, body?.borrador);
  }

  @Version("1")
  @Roles(Role.admin)
  @Post("sedes/:id/api/claves")
  apiCrearClave(@Param("id") id: string, @Body() body: { nombre?: string }, @CurrentUser() user: AuthenticatedUser) {
    return this.red.apiCrearClave(id, body?.nombre ?? "", user.username);
  }

  @Version("1")
  @Roles(Role.admin)
  @Post("sedes/:id/api/claves/:claveId/revocar")
  apiRevocarClave(@Param("id") id: string, @Param("claveId") claveId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.red.apiRevocarClave(id, claveId, user.username);
  }
}
