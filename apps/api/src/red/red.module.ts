import { Module } from "@nestjs/common";
import { Planos3dService } from "./planos3d.service";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { AuthModule } from "../auth/auth.module";
import { SedeApiModule } from "../sede-api/sede-api.module";
import { RedController } from "./red.controller";
import { RedService } from "./red.service";
import { GravixService } from "./gravix.service";
import { GravixProxyInterceptor } from "./gravix-proxy.interceptor";

/** Solo en el servidor central (GRAVIX_MODO=central): red por fases y sedes Gravix. */
@Module({
  imports: [AuthModule, SedeApiModule],
  controllers: [RedController],
  providers: [RedService, GravixService, Planos3dService, { provide: APP_INTERCEPTOR, useClass: GravixProxyInterceptor }],
  exports: [GravixService],
})
export class RedModule {}
