import "reflect-metadata";
import fs from "node:fs";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, NestFastifyApplication } from "@nestjs/platform-fastify";
import { WsAdapter } from "@nestjs/platform-ws";
import { Logger, ValidationPipe, VersioningType } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Logger as PinoLogger } from "nestjs-pino";
import fastifyCors from "@fastify/cors";
import fastifyMultipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter";
import { startExternalGateway } from "./external-gateway";
import { getAreaUploadsDir, AREA_UPLOADS_URL_PREFIX } from "./areas/area-uploads.util";

/**
 * En produccion avisa (en el log, nivel error) si las claves de sesion son las de ejemplo o muy cortas.
 * No detiene la API para no dejar sin servicio a una sede por un .env incompleto.
 */
function avisarSecretosDebiles(config: ConfigService) {
  if (config.get<string>("NODE_ENV") !== "production") return;
  for (const nombre of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"]) {
    const valor = config.get<string>(nombre) ?? "";
    if (valor.length < 32 || /^(change|cambia)/i.test(valor)) {
      Logger.error(`${nombre} es debil o de ejemplo: ponga 32+ caracteres aleatorios en el .env (ver docs/seguridad.md)`, "Seguridad");
    }
  }
}

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    // La web (nginx, puerto 5443) reenvia /api a la API: sin esto todas las peticiones llegarian con la
    // IP del contenedor web y el limite de intentos de inicio de sesion bloquearia a todos a la vez.
    // Solo se confia en X-Forwarded-For si viene de la propia maquina o de la red interna de Docker, asi
    // un cliente que llama directo al puerto 3010 no puede inventarse otra IP.
    new FastifyAdapter({ trustProxy: ["127.0.0.1", "::1", "172.16.0.0/12"] }),
    { bufferLogs: true },
  );

  app.useLogger(app.get(PinoLogger));

  const config = app.get(ConfigService);
  avisarSecretosDebiles(config);

  app.useWebSocketAdapter(new WsAdapter(app));

  // Cabeceras de seguridad basicas en todas las respuestas (sin dependencias extra).
  app
    .getHttpAdapter()
    .getInstance()
    .addHook("onSend", async (_req: unknown, reply: { header: (k: string, v: string) => void }) => {
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header("X-Frame-Options", "DENY");
      reply.header("Referrer-Policy", "no-referrer");
      reply.header("X-Permitted-Cross-Domain-Policies", "none");
    });

  await app.register(fastifyCors as any, {
    origin: config.get<string>("CORS_ORIGIN", "http://localhost:5173"),
    credentials: true,
  });

  await app.register(fastifyMultipart as any, {
    limits: { fileSize: 8 * 1024 * 1024, files: 1 },
    throwFileSizeLimit: true,
  });

  const areaUploadsDir = getAreaUploadsDir(config);
  fs.mkdirSync(areaUploadsDir, { recursive: true });
  await app.register(fastifyStatic as any, {
    root: areaUploadsDir,
    prefix: AREA_UPLOADS_URL_PREFIX,
  });

  app.enableVersioning({ type: VersioningType.URI, defaultVersion: "1" });
  app.setGlobalPrefix("api");
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  const port = config.get<number>("API_PORT", 3000);
  await app.listen(port, "0.0.0.0");
  Logger.log(`API lista en http://localhost:${port}/api/v1`, "Bootstrap");

  const externalPort = config.get<number>("EXTERNAL_API_PORT");
  if (externalPort) {
    startExternalGateway(externalPort, port);
  }
}

bootstrap();
