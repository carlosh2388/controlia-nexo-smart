import { test } from "node:test";
import assert from "node:assert/strict";
import { LoginLimiter } from "../src/auth/login-limiter";

function reloj(inicio = 1_000_000) {
  let t = inicio;
  return { ahora: () => t, avanzar: (ms: number) => (t += ms) };
}

test("permite intentar mientras no se llega al maximo de fallos", () => {
  const r = reloj();
  const l = new LoginLimiter({ maxFallos: 3, ventanaMs: 60_000 }, r.ahora);
  l.fallo("admin", "10.0.0.1");
  l.fallo("admin", "10.0.0.1");
  assert.equal(l.esperaSegundos("admin", "10.0.0.1"), 0);
});

test("bloquea al llegar al maximo y libera al terminar la ventana", () => {
  const r = reloj();
  const l = new LoginLimiter({ maxFallos: 3, ventanaMs: 60_000 }, r.ahora);
  for (let i = 0; i < 3; i++) l.fallo("admin", "10.0.0.1");
  assert.equal(l.esperaSegundos("admin", "10.0.0.1"), 60);
  r.avanzar(30_000);
  assert.equal(l.esperaSegundos("admin", "10.0.0.1"), 30);
  r.avanzar(30_000);
  assert.equal(l.esperaSegundos("admin", "10.0.0.1"), 0);
});

test("el bloqueo es por usuario aunque cambie la IP", () => {
  const r = reloj();
  const l = new LoginLimiter({ maxFallos: 2, ventanaMs: 60_000 }, r.ahora);
  l.fallo("Admin", "10.0.0.1");
  l.fallo("admin ", "10.0.0.2");
  assert.ok(l.esperaSegundos("admin", "10.0.0.9") > 0);
});

test("el bloqueo es por IP aunque cambie el usuario", () => {
  const r = reloj();
  const l = new LoginLimiter({ maxFallos: 2, ventanaMs: 60_000 }, r.ahora);
  l.fallo("ana", "10.0.0.5");
  l.fallo("luis", "10.0.0.5");
  assert.ok(l.esperaSegundos("pedro", "10.0.0.5") > 0);
  assert.equal(l.esperaSegundos("pedro", "10.0.0.6"), 0);
});

test("un inicio de sesion correcto limpia el contador", () => {
  const r = reloj();
  const l = new LoginLimiter({ maxFallos: 2, ventanaMs: 60_000 }, r.ahora);
  l.fallo("admin", "10.0.0.1");
  l.exito("admin", "10.0.0.1");
  l.fallo("admin", "10.0.0.1");
  assert.equal(l.esperaSegundos("admin", "10.0.0.1"), 0);
});
