#!/usr/bin/env node
/**
 * Ubica los equipos de una sede en su plano 3D a partir del PDF de ubicacion de sensores
 * (el mismo procedimiento que se uso con SENSORES ESCUINTLA.pdf). Ver README.md.
 *
 *   node importar-sensores.mjs --pdf SENSORES.pdf --control control.json --sede <id> \
 *        --api https://192.168.70.4:5443/api/v1 --key <API key admin> [--pagina 1] [--subir] [--reemplazar]
 *
 * Sin --subir solo muestra el resultado y guarda posiciones-<sede>.json (para revisar antes).
 * control.json: [{ "pdf": [x, y], "plano": [x, y] }, ...] con 3 o mas puntos (esquinas, columnas...):
 *   - pdf: coordenadas en puntos del PDF (las imprime --listar).
 *   - plano: pixeles de la IMAGEN GUARDADA de la sede (Sedes en 3D), 0,0 = esquina superior izquierda.
 */
import fs from "node:fs";
import { parseArgs } from "node:util";

const { values: a } = parseArgs({
  options: {
    pdf: { type: "string" },
    pagina: { type: "string", default: "1" },
    control: { type: "string" },
    sede: { type: "string" },
    api: { type: "string" },
    key: { type: "string" },
    patron: { type: "string", default: "^HES[-_A-Za-z0-9]*$" },
    // x0,y0,x1,y1 en puntos del PDF: solo se leen los codigos dentro del dibujo (no la tabla o leyenda).
    zona: { type: "string" },
    listar: { type: "boolean", default: false },
    subir: { type: "boolean", default: false },
    reemplazar: { type: "boolean", default: false },
    inseguro: { type: "boolean", default: false },
  },
});
const salir = (m) => {
  console.error(m);
  process.exit(1);
};
if (!a.pdf) salir("Falta --pdf");
if (a.inseguro) process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // certificado propio del servidor de pruebas

// 1. Codigos del PDF con su posicion (texto real del PDF: no sirve un PDF escaneado).
const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(a.pdf)) }).promise;
const pag = await doc.getPage(Number(a.pagina));
const vista = pag.getViewport({ scale: 1 });
const re = new RegExp(a.patron);
const zona = a.zona ? a.zona.split(",").map(Number) : null;
if (zona && (zona.length !== 4 || zona.some((v) => !Number.isFinite(v)))) salir("--zona debe ser x0,y0,x1,y1");
const codigos = [];
for (const it of (await pag.getTextContent()).items) {
  const t = String(it.str ?? "").trim();
  if (!re.test(t)) continue;
  // Centro del texto, con y hacia abajo como en una imagen.
  const [x, y] = vista.convertToViewportPoint(it.transform[4] + (it.width ?? 0) / 2, it.transform[5] + (it.height ?? 0) / 2);
  if (zona && (x < zona[0] || x > zona[2] || y < zona[1] || y > zona[3])) continue;
  codigos.push({ codigo: t, x, y });
}
console.log(`PDF: ${codigos.length} codigo(s) en la pagina ${a.pagina} (${Math.round(vista.width)} x ${Math.round(vista.height)} pt)`);
if (!codigos.length) salir("El PDF no trae codigos como texto (¿es escaneado?). Hay que ubicarlos a mano con «Ubicar equipos».");
if (a.listar) {
  for (const c of codigos) console.log(`${c.codigo}\t${c.x.toFixed(1)}\t${c.y.toFixed(1)}`);
  process.exit(0);
}

// 2. Transformacion PDF -> plano (afin, minimos cuadrados) con los puntos de control.
if (!a.control) salir("Falta --control (o use --listar para ver las coordenadas del PDF)");
const ctl = JSON.parse(fs.readFileSync(a.control, "utf8"));
if (!Array.isArray(ctl) || ctl.length < 3) salir("control.json necesita 3 o mas puntos");
const resolver = (A, b) => {
  const n = A.length;
  const M = A.map((f, i) => [...f, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) salir("Los puntos de control estan alineados: elija puntos separados en el plano");
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((f, i) => f[n] / f[i]);
};
const ajuste = (eje) => {
  const AtA = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const Atb = [0, 0, 0];
  for (const p of ctl) {
    const f = [p.pdf[0], p.pdf[1], 1];
    for (let i = 0; i < 3; i++) {
      Atb[i] += f[i] * p.plano[eje];
      for (let j = 0; j < 3; j++) AtA[i][j] += f[i] * f[j];
    }
  }
  return resolver(AtA, Atb);
};
const [ax, ay] = [ajuste(0), ajuste(1)];
const T = (x, y) => [ax[0] * x + ax[1] * y + ax[2], ay[0] * x + ay[1] * y + ay[2]];
const err = Math.max(...ctl.map((p) => Math.hypot(T(...p.pdf)[0] - p.plano[0], T(...p.pdf)[1] - p.plano[1])));
console.log(`Alineacion: error maximo en los puntos de control ${err.toFixed(1)} px${err > 25 ? "  (ALTO: revise los puntos)" : ""}`);

// 3. Pixeles de la imagen guardada -> coordenadas del plano (la imagen guardada es el recorte "caja").
let caja = [0, 0];
const api = a.api?.replace(/\/$/, "");
const h = { "x-api-key": a.key ?? "" };
if (api && a.sede) {
  const r = await fetch(`${api}/red/sedes/${encodeURIComponent(a.sede)}/plano-3d`, { headers: h });
  if (!r.ok) salir(`No se pudo leer el plano de la sede ${a.sede}: ${r.status} ${await r.text()}`);
  const p = await r.json();
  caja = p.datos.plan.caja;
  console.log(`Plano de la sede: v${p.version}, ${p.datos.plan.muros.length} paredes, recuadro ${caja.join(", ")}`);
}
const puntos = {};
const repetidos = new Set();
for (const c of codigos) {
  const [x, y] = T(c.x, c.y);
  const q = [Math.round((x + caja[0]) * 10) / 10, Math.round((y + caja[1]) * 10) / 10];
  if (puntos[c.codigo]) repetidos.add(c.codigo);
  else puntos[c.codigo] = q;
}
if (repetidos.size) {
  console.log(`${repetidos.size} codigo(s) aparecen mas de una vez (se usa el primero): ${[...repetidos].slice(0, 12).join(", ")}${repetidos.size > 12 ? "…" : ""}`);
  console.log("Si el PDF tiene una tabla o leyenda con los codigos, limite la lectura al dibujo con --zona x0,y0,x1,y1 (ver --listar).");
}
const archivo = `posiciones-${a.sede ?? "sede"}.json`;
fs.writeFileSync(archivo, JSON.stringify(puntos, null, 1));
console.log(`${Object.keys(puntos).length} posicion(es) en ${archivo}`);

// 4. Subir (solo con --subir). La clave de cada equipo en Nodivo es su codigo de inventario HES.
if (!a.subir) {
  console.log("Revise el archivo y vuelva a correr con --subir para guardarlas en la sede.");
  process.exit(0);
}
if (!api || !a.sede || !a.key) salir("Para subir hacen falta --api, --sede y --key (API key de administrador)");
const r = await fetch(`${api}/red/sedes/${encodeURIComponent(a.sede)}/plano/puntos`, {
  method: "PUT",
  headers: { ...h, "Content-Type": "application/json" },
  body: JSON.stringify({ puntos, reemplazar: a.reemplazar }),
});
if (!r.ok) salir(`La API rechazo las posiciones: ${r.status} ${await r.text()}`);
console.log(`Listo: ${Object.keys((await r.json()).puntos).length} posicion(es) guardadas en la sede ${a.sede}.`);
