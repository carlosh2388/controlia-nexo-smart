import "reflect-metadata";
import { test } from "node:test";
import assert from "node:assert/strict";
import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { RolesGuard } from "../src/auth/guards/roles.guard";

/** Contexto falso de Nest: solo lo que usa RolesGuard (handler, clase y request.user). */
function contexto(roles: string[] | undefined, usuario?: { role: string }) {
  const handler = () => undefined;
  class Ctrl {}
  const reflector = {
    getAllAndOverride: () => roles,
  } as unknown as Reflector;
  const ctx = {
    getHandler: () => handler,
    getClass: () => Ctrl,
    switchToHttp: () => ({ getRequest: () => ({ user: usuario }) }),
  };
  return { guard: new RolesGuard(reflector), ctx: ctx as never };
}

test("sin roles exigidos deja pasar", () => {
  const { guard, ctx } = contexto(undefined, { role: "viewer" });
  assert.equal(guard.canActivate(ctx), true);
});

test("deja pasar si el rol del usuario esta permitido", () => {
  const { guard, ctx } = contexto(["admin", "operator"], { role: "operator" });
  assert.equal(guard.canActivate(ctx), true);
});

test("rechaza a un viewer en una accion de operador", () => {
  const { guard, ctx } = contexto(["admin", "operator"], { role: "viewer" });
  assert.throws(() => guard.canActivate(ctx), ForbiddenException);
});

test("rechaza si no hay usuario autenticado", () => {
  const { guard, ctx } = contexto(["admin"]);
  assert.throws(() => guard.canActivate(ctx), ForbiddenException);
});

test("la API key de un agente no puede hacer acciones de admin", () => {
  const { guard, ctx } = contexto(["admin"], { role: "agent" });
  assert.throws(() => guard.canActivate(ctx), ForbiddenException);
});
