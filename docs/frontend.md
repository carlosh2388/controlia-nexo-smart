# Frontend

Ubicacion: `apps/web`

## Rutas

| Ruta | Componente | Descripcion |
| --- | --- | --- |
| `/login` | `Login.tsx` | Inicio de sesion |
| `/devices` | `Devices.tsx` | Panel autenticado |
| `*` | Redirect | Redirige a `/devices` |

## Vistas del Panel

`Devices.tsx` administra tres modos (pestañas "Vista Operativa" / "Vista de Edificio" /
"Gestion Inteligente" - sin el prefijo "Opcion N" que tenian antes):

1. **Vista Operativa**: tarjetas/listas de dispositivos agrupadas por categoria (Iluminacion,
   Climatizacion, Sensores, Toma/Switch, ...) via `inferDeviceKind`; cada seccion tiene su propio
   encabezado colapsable (clic para expandir/ocultar) y las tarjetas dentro quedan ordenadas
   alfabeticamente. Incluye tarjetas de conteo por protocolo (MQTT/HTTP/BACnet/LoRaWAN/eWeLink).
2. **Vista de edificio** (`routes/BuildingView.tsx` + `components/edificio3d/`): ver la seccion
   "Vista de Edificio 3D" mas abajo. Los niveles sin contornos en el plano siguen mostrando la
   vista anterior de tarjetas por area.
3. **Gestion Inteligente**: CRUD visual de reglas de automatizacion.

```mermaid
flowchart TB
  App --> Login
  App --> RequireAuth
  RequireAuth --> Devices
  Devices --> Classic[Vista Operativa]
  Devices --> BuildingView[Vista de Edificio]
  Devices --> Automations[Gestion Inteligente]
  Classic --> AddDeviceForm
  Classic --> ImportHomeAssistant
  Classic --> ImportMqtt
  Classic --> ImportBacnet
  BuildingView --> AreasAPI[/GET areas/]
  BuildingView --> ClimateControlPanel
  Automations --> AutomationsAPI[/GET-POST-PATCH automations/]
```

> Dispositivos que llega a crear un `Agente_Go` (ver [`agente-go.md`](./agente-go.md)) se
> renderizan con este mismo codigo sin cambios - no hay una vista ni un componente distinto para
> ellos, solo aparecen como tarjetas sueltas sin area hasta que alguien los asigna manualmente.

## Vista de Edificio 3D

Componentes en `apps/web/src/components/edificio3d/`:

| Archivo | Qué hace |
| --- | --- |
| `Edificio3D.tsx` | Escena principal: indicadores del nivel, plano con modos y capas, relieve, interior, panel y avisos de órdenes |
| `CuartoInterior.tsx` | Cuarto 3D (CSS 3D, sin librerías): lámparas, aires con flujo de aire, sensores, botonera, vidrio de privacidad y muebles genéricos según el nombre del área. Se gira arrastrando, con botones o en "Órbita" |
| `PanelEquipo.tsx` | Panel de control del equipo elegido: luz, privacidad, aire (abre `ClimateControlPanel`), sensor (tendencia de 24 h + `SensorReadingPanel` con su botón de Tendencias) y botonera |
| `clasificar.ts` | Clasifica cada equipo en luz, privacidad, aire o sensor; promedia el ambiente del área |
| `useDiaNoche.ts` | Día/noche de la escena: automático (día de 06:00 a 18:00, hora del navegador) o fijo en Día/Noche, recordado en `localStorage` |

Flujo: **1. Plano** (render real con las áreas coloreadas por Estado, Temperatura o CO₂) → **2. Relieve**
(el área elegida se levanta y la cámara se acerca) → **3. Interior** (cuarto 3D con los equipos reales).

Reglas importantes:

- **Vidrio de privacidad:** el film inteligente se vuelve transparente con corriente. Home Assistant reporta
  `on` con el vidrio **transparente**; la vista toma "privacidad activa / vidrio opaco" cuando el switch está
  `off` (`privacidadActiva()` en `clasificar.ts`).
- **Órdenes:** usan `POST /devices/:id/command` (rol operador o admin). Se muestra el cambio al instante y
  se confirma o revierte según la respuesta; después se recargan las áreas.
- **Equipos de solo lectura** (descubiertos por un Agente Go sin canal de órdenes) muestran "Solo lectura".
- **CO₂ alto:** 1 200 ppm o más pinta el área en rojo.
- Áreas sin equipos se ven en gris con la etiqueta "sin automatizar".

### Contornos de áreas

Cada área se dibuja con `areas.points`: polígono en pixeles de `public/areas/isometrico-general-1.jpg`
(1400x788). Las 20 áreas del Nivel 10 tienen contorno desde el 2026-12-01; se ubicaron con el mini-plano
que trae cada foto de área (esquina superior derecha, área en rojo) y un ajuste afín al render.

No hay pantalla ni endpoint para editarlos todavía; se guardan por SQL:

```sql
UPDATE areas a SET points = '[[x1,y1],[x2,y2],[x3,y3],[x4,y4]]'::jsonb
FROM tenants t WHERE t.id = a."tenantId" AND t.level = 'Nivel 10' AND a.slug = 'oficina-1';
```

Respaldo de los contornos anteriores en el servidor de pruebas: `~/respaldo-contornos-areas-20261130.txt`.

## Encabezado y Gravix

- El encabezado (`routes/Devices.tsx`) mantiene el orden: logo · buscador (Ctrl K) · edificio y reloj · usuario y Salir · **Agente activo**. Debajo van el título de la pantalla y las pestañas.
- Pestañas: icono y color propio por vista, animación al pasar el cursor y una ayuda con lo que hay en la pantalla (`components/PestanaIcono.tsx`, CSS en `index.css`).
- **Agente activo** (`components/AgenteEstado.tsx`): núcleo hexagonal con ondas a los lados (no gira). Siempre dice «Agente activo · en tiempo real»; no hay estado «Transmitiendo». Se pone en rojo («Agente inactivo») y muestra una franja con «Reintentar ahora» si:
  - la API no responde (`GET /auth/me` cada 15 s; cualquier respuesta < 500 cuenta como viva),
  - el WebSocket lleva más de 20 s desconectado (`store/conexion.store.ts`; `useDeviceSocket` reconecta solo: 5 s, 10 s… hasta 30 s),
  - un agente que sincronizó en las últimas 24 h lleva más de 2 min sin hacerlo (`/devices/agent-status`, que también trae los agentes de las sedes Gravix).
  Al pasar el cursor muestra el estado de cada servicio y las últimas 3 actividades.
- **Gravix como robot** (`components/asistente/GravixRobot.tsx` + `gravix-robot.css`): botón flotante, encabezado del panel de Gravix y tarjeta de Gravix del Centro de mando. Flota, parpadea, sigue el cursor y saluda al pasarle el cursor. Estados: espera (cian), escuchando (verde), pensando (violeta), hablando (azul) y alerta (ámbar, hay alarma crítica). `Gravix.tsx` publica el estado en `useGravixEstado` para que todos los robots vayan iguales.

## Estado y Datos

- `zustand`: tokens y usuario autenticado; estado del WebSocket (`conexion.store.ts`); estado del robot de Gravix.
- `@tanstack/react-query`: cache y refetch de dispositivos, areas y reglas.
- `axios`: cliente REST.
- `WebSocket`: refresca cache cuando cambian estados y se reconecta solo si se cae.

## Assets

Las imagenes de areas estan en:

```text
apps/web/public/areas/
```

Archivos destacados:

- `isometrico-general-1.jpg`: plano principal de la vista de edificio.
- `planta-general.jpg`: planta general.
- Imagenes por area: `cctv.jpg`, `sala-presidencial.jpg`, `oficina-3.jpg`, etc.


## Sesión

La sesión queda abierta hasta que el usuario presiona **Salir** (`api/client.ts`):

- El acceso dura 15 min y se renueva solo 2 min antes de vencer, aunque nadie toque la pantalla (modo sala de control / ampliado). También se renueva al volver a la pestaña, al despertar la PC o al volver la red.
- Cada renovación guarda el acceso **y** la llave de renovación nueva: el servidor invalida la anterior (antes se guardaba solo el acceso y la sesión se cerraba a los ~30 min).
- Solo se cierra si el servidor rechaza la llave (401/403). Si la API se reinicia o falla la red, reintenta cada 30 s sin sacar al usuario.
- Las pestañas comparten la sesión (evento `storage`): si otra pestaña renovó, se usa su llave; si una sale, salen todas.
- El WebSocket lee el token vigente al reconectar y no se corta en cada renovación.
- La llave de renovación dura 30 días (`JWT_REFRESH_EXPIRES_IN=30d` en el `.env` del central desde el 2026-12-08) y se renueva con cada uso: solo vence si nadie abre la app en 30 días.
