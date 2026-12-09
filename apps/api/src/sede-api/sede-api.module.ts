import { Module } from "@nestjs/common";
import { SedeApiExternoController } from "./sede-api-externo.controller";
import { SedeApiService } from "./sede-api.service";

/**
 * API de la sede para sistemas de afuera (JSON v1 / v2 como api-SIASA). Se carga en el central y en el
 * Gravix de sede; la pantalla de configuracion usa RedController (central) o SedeController (sede).
 */
@Module({
  controllers: [SedeApiExternoController],
  providers: [SedeApiService],
  exports: [SedeApiService],
})
export class SedeApiModule {}
