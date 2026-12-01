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

## Estado y Datos

- `zustand`: tokens y usuario autenticado.
- `@tanstack/react-query`: cache y refetch de dispositivos, areas y reglas.
- `axios`: cliente REST.
- `WebSocket`: refresca cache cuando cambian estados.

## Assets

Las imagenes de areas estan en:

```text
apps/web/public/areas/
```

Archivos destacados:

- `isometrico-general-1.jpg`: plano principal de la vista de edificio.
- `planta-general.jpg`: planta general.
- Imagenes por area: `cctv.jpg`, `sala-presidencial.jpg`, `oficina-3.jpg`, etc.

