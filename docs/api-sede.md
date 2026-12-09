# API de la sede (JSON v1 / v2 como api-SIASA)

Cada sede publica lo que leen sus Agentes Go directos con **el mismo formato que api-SIASA**, para que un
sistema de afuera (por ejemplo el monitoreo central) lo consuma con su propia `x-api-key`.

- **Por defecto: v1** (como `MODBUS_AUTO_ACTIVE_VERSION=1`). v2 solo si un administrador lo elige y guarda.
- **Sede con Gravix propio:** la API la publica el Gravix de la sede, en su IP. La configuración se guarda en la sede.
- **Sede sin Gravix** (sus agentes mandan al central, como Sede Central TEC): la publica el Centro de mando.

## Endpoints para afuera

| Dónde | Ruta | Qué entrega |
| --- | --- | --- |
| Gravix de sede | `GET /api/ebo/modbus-auto` | El formato elegido (v1 o v2). Con «Permitir ?version=» acepta `?version=1` o `?version=2` |
| Gravix de sede | `GET /api/ebo/modbus-auto-v2` | Siempre v2 |
| Gravix de sede | `GET /api/ebo/modbus-auto/health` | Versión activa, equipos, en línea, última lectura, `antiguedad_s`, `stale` |
| Central | `GET /api/sedes/<sede>/ebo/modbus-auto` (y `-v2`, `/health`) | Lo mismo, para sedes sin Gravix |

Clave: cabecera `x-api-key` (o `?api_key=`), igual que api-SIASA. Mensajes iguales: `401 {"message":"API key requerida"}`,
`403 {"message":"API key invalida"}`. Cada clave sirve solo para su sede, solo lee y se guarda como hash (se muestra una vez).
API pausada → `503 {"message":"API de la sede pausada"}`. Con «Responder 503» y el dato más viejo que el límite →
`503 {"message":"Datos de la sede no actualizados", "error":"sin lectura buena desde hace N s"}`.

La respuesta v1 **no lleva `lectura`** (pedido del usuario el 2026-12-08); el estado del dato está en `/health`.

## Pantalla «API de la sede» (solo administradores)

- Centro de mando → sede → botón **API de la sede** (sedes con Gravix y sedes nuevas).
- Gravix de sede → Equipos → pestaña **API de la sede**.

Nada cambia hacia afuera hasta **Guardar y publicar**; cada cambio queda en el historial (quién, cuándo, qué).
Se controla:

1. Formato v1 / v2, permitir `?version=`, equipos fuera de línea (como api-SIASA: v1 sí, v2 no / siempre / nunca), 503 por dato viejo.
2. Check list de equipos. Por equipo: `device_id` v1, número de serie (= `device_id` v2), nombre v2, código HES, vigilante (ION) y ficha
   (area, building, floor, group, room, fase_energy, capacity, code_inventory). Vacío = valor de api-SIASA. Si un medidor está dos
   veces (directo y por EBO) se publica el directo.
3. Campos de la ficha y grupos de métricas que se entregan.
4. Claves (crear / revocar).

## Cómo se arma (código)

`apps/api/src/sede-api/`:

| Archivo | Qué hace |
| --- | --- |
| `formato-siasa.ts` | Copia de `formatModbusAutoPayload` (v1) y `formatModbusAutoV2Payload` (v2) de api-SIASA: listas de métricas por tipo (PM2130 11, ION7400 35, generador 19), unidades, transferencia comercial / generador del ION (con la regla de Escuintla), vigilantes, orden de los equipos |
| `sede-api.service.ts` | Equipos Modbus de los agentes, clasificación (PM2130-N, ANALIZADOR-N / ION7400-N, generador), configuración, claves e historial |
| `sede-api-externo.controller.ts` | Rutas para afuera (sin versión `/v1`) |

Tablas: `sede_api_config`, `sede_api_claves`, `sede_api_cambios` (migración `20261208190000_sede_api`).
Rutas de la pantalla: `GET/PUT /red/sedes/:id/api`, `POST .../vista-previa`, `POST .../claves`, `POST .../claves/:id/revocar`
(central; si la sede tiene Gravix se reenvían a `/sede/api...` con la clave del centro) y `/sede/api...` en el Gravix de sede.

Diferencias con api-SIASA a tener en cuenta:

- Armónicos v2: el agente los lee en V / A (`harm_v_a_NN`, `harm_i_a_NN`); se entregan como `voltage_a_n_harmonic_NN` /
  `current_a_harmonic_NN` en **% de la fundamental**. No hay armónicos línea-línea.
- Métrica que el equipo no reporta (por ejemplo fase C de un monofásico) sale en 0, como en api-SIASA.
- Vigilante por omisión: ION 1 y 5 que traen las señales (como Escuintla); se cambia por equipo.

Verificado el 2026-12-08 contra la respuesta real de api-SIASA Escuintla: mismos equipos, orden, métricas, unidades y
comercial / generador. Faltaban `building`, `floor`, `group` y `room`, porque los equipos del agente no los tienen en su ficha:
se llenan en la columna **Ficha**.
