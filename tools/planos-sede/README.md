# Planos 3D de sedes nuevas

Cómo se arma el plano 3D de una sede, igual que el de Escuintla.

## Qué se necesita de la sede

| Archivo | Para qué | Requisito |
|---|---|---|
| Plano general (PNG o JPG) | Piso y paredes del 3D | Vista desde arriba, sin perspectiva, buena resolución |
| PDF de ubicación de sensores | Posición de cada equipo | Exportado de CAD, con los códigos **HES como texto** (no escaneado) |
| Planos por módulo (opcional) | Nombres y límites de módulos | — |

El código HES del PDF tiene que ser el mismo que el código de inventario del equipo en Nodivo
(`tag_code_inventory` de los sensores, código de inventario de los medidores).

## Paso 1: guardar el plano (en la web)

Centro de mando → **Sedes en 3D** → elegir «Mapa de Guatemala» o Escuintla → en el visor
**Cargar plano** → revisar las paredes detectadas (tipo de plano, sensibilidad, ancho real en
metros) → **Levantar en 3D** → **Guardar en Nodivo** → elegir la sede.

Queda guardado en la base (`planos_sede`) con versiones: se puede volver a una anterior desde el
selector «Versión».

## Paso 2: ubicar los equipos desde el PDF

```
cd tools/planos-sede && npm install
node importar-sensores.mjs --pdf SENSORES.pdf --listar        # códigos y coordenadas del PDF
```

Si el PDF trae además una tabla o leyenda con los mismos códigos (Escuintla la tiene a la derecha,
x ≥ 1400), se lee solo el dibujo con `--zona 0,0,1390,1684` (puntos del PDF).

Elegir 3 o más puntos que se reconozcan en el PDF y en la imagen guardada de la sede (esquinas del
edificio, columnas) y escribirlos en `control.json`:

```json
[
  { "pdf": [102.5, 88.0],  "plano": [210, 145] },
  { "pdf": [1490.0, 92.3], "plano": [3605, 160] },
  { "pdf": [1488.1, 1010], "plano": [3590, 2480] }
]
```

```
node importar-sensores.mjs --pdf SENSORES.pdf --control control.json --sede <id> \
     --api https://192.168.70.4:5443/api/v1 --key <API key admin> --inseguro      # revisar
node importar-sensores.mjs ... --subir                                           # guardar
```

Los equipos que no estén en el PDF aparecen como «por ubicar» y se colocan con **Ubicar equipos**.
Un punto movido a mano reemplaza al del PDF.

## Cómo funciona

- API: `GET/POST /red/sedes/:id/plano-3d`, `GET .../plano-3d/imagen`, `POST .../plano-3d/:version/restaurar`,
  `DELETE .../plano-3d`, `GET /red/planos-3d`; posiciones en `PUT /red/sedes/:id/plano` (una) y
  `PUT /red/sedes/:id/plano/puntos` (todas).
- El visor (`apps/web/public/sedes-3d/escuintla.html`) recibe de Nodivo el plano (`nodivo:plano-sede`)
  y los equipos en vivo de la sede (`nodivo:equipos-sede`): medidores de la sede y sensores de los
  agentes asignados a ella. La clave de cada equipo es su código HES (o su nombre si no tiene).
- Escuintla sigue usando su plano integrado (módulos, áreas y posiciones del PDF de SIASA).
