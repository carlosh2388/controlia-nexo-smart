import { Controller, Get, NotFoundException, Param, Query, Req, Res, VERSION_NEUTRAL } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { SEDE_LOCAL, SedeApiService } from "./sede-api.service";

const MODO_SEDE = process.env.GRAVIX_MODO === "sede";

/**
 * API de la sede para sistemas de afuera, con las mismas rutas, formato y mensajes que api-SIASA:
 *  - Gravix de sede:  GET /api/ebo/modbus-auto            (v1 o v2 segun la configuracion; ?version=1|2)
 *                     GET /api/ebo/modbus-auto-v2         (siempre v2)
 *                     GET /api/ebo/modbus-auto/health
 *  - Servidor central (sedes sin Gravix): las mismas rutas con /api/sedes/<sede>/ebo/...
 * Clave: x-api-key (o ?api_key=) de la propia sede, creada en la pestaña "API de la sede".
 */
@Controller({ version: VERSION_NEUTRAL })
export class SedeApiExternoController {
  constructor(private readonly api: SedeApiService) {}

  @Get("ebo/modbus-auto")
  local(@Req() req: FastifyRequest, @Res() res: FastifyReply, @Query("version") version?: string) {
    return this.responder(this.soloSede(), req, res, version);
  }

  @Get("ebo/modbus-auto-v2")
  localV2(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.responder(this.soloSede(), req, res, "2", true);
  }

  @Get("ebo/modbus-auto/health")
  localSalud(@Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.saludDe(this.soloSede(), req, res);
  }

  @Get("sedes/:sede/ebo/modbus-auto")
  central(@Param("sede") sede: string, @Req() req: FastifyRequest, @Res() res: FastifyReply, @Query("version") version?: string) {
    return this.responder(this.soloCentral(sede), req, res, version);
  }

  @Get("sedes/:sede/ebo/modbus-auto-v2")
  centralV2(@Param("sede") sede: string, @Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.responder(this.soloCentral(sede), req, res, "2", true);
  }

  @Get("sedes/:sede/ebo/modbus-auto/health")
  centralSalud(@Param("sede") sede: string, @Req() req: FastifyRequest, @Res() res: FastifyReply) {
    return this.saludDe(this.soloCentral(sede), req, res);
  }

  private soloSede() {
    if (!MODO_SEDE) throw new NotFoundException("En el Centro de mando use /api/sedes/<sede>/ebo/modbus-auto");
    return SEDE_LOCAL;
  }

  private soloCentral(sede: string) {
    if (MODO_SEDE) throw new NotFoundException("En el Gravix de sede use /api/ebo/modbus-auto");
    return sede;
  }

  /** Igual que apiKeyAuth de api-SIASA: 401 sin clave, 403 clave invalida. */
  private async autorizar(sede: string, req: FastifyRequest, res: FastifyReply) {
    const h = req.headers["x-api-key"];
    const raw = (typeof h === "string" ? h : Array.isArray(h) ? h[0] : undefined) ?? (req.query as { api_key?: string } | undefined)?.api_key;
    if (!raw) {
      res.status(401).send({ message: "API key requerida" });
      return false;
    }
    if (!(await this.api.claveValida(sede, String(raw)))) {
      res.status(403).send({ message: "API key invalida" });
      return false;
    }
    return true;
  }

  private async responder(sede: string, req: FastifyRequest, res: FastifyReply, version?: string, forzar = false) {
    if (!(await this.autorizar(sede, req, res))) return;
    const r = await this.api.respuesta(sede, version, forzar);
    res.status(r.status).header("Cache-Control", "no-store").send(r.body);
  }

  private async saludDe(sede: string, req: FastifyRequest, res: FastifyReply) {
    if (!(await this.autorizar(sede, req, res))) return;
    res.header("Cache-Control", "no-store").send(await this.api.salud(sede));
  }
}
