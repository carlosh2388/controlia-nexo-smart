# Despliegue

## Docker Compose

El stack completo se levanta con:

```bash
docker-compose up -d --build
```

Servicios publicados por defecto:

| Servicio | Puerto host | Puerto contenedor |
| --- | ---: | ---: |
| web | 5173 | 80 |
| api | 3010 | 3000 |
| postgres | 5432 | 5432 |
| redis | 6379 | 6379 |
| mosquitto | 1883 | 1883 |

En el servidor `192.168.70.4`, el puerto `5432` ya estaba ocupado por otro contenedor, por lo que Postgres del proyecto se deja interno en Docker y la API accede por hostname `postgres`.

Postgres usa la imagen `siasa-postgres-timescale:16.15-2.31.0` (`docker/postgres/Dockerfile`). En el
servidor se carga sin compilar alli: `docker save siasa-postgres-timescale:16.15-2.31.0 | gzip | ssh
api@192.168.70.4 'gunzip | docker load'` y luego `docker compose up -d --no-build postgres` (mismo
volumen de datos). Antes de tocar la base: `pg_dump -Fc` a `~/backups/`.

El servidor no es un repositorio git: se despliega copiando los archivos (tar) a `~/siasa-iot-platform`.

## Variables

> Las claves reales (JWT, base de datos, Redis, Gravix) van solo en el `.env` del servidor. Lista, como generarlas y como cambiarlas: [seguridad.md](./seguridad.md). Los valores de abajo son de ejemplo para desarrollo.

API:

```env
POSTGRES_PASSWORD=<openssl rand -hex 24>
REDIS_PASSWORD=<openssl rand -hex 24>
GRAVIX_KEYS_SECRET=<llave de las sedes Gravix>
MQTT_URL=mqtt://mosquitto:1883
JWT_ACCESS_SECRET=<openssl rand -hex 32>
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_SECRET=<openssl rand -hex 32>
JWT_REFRESH_EXPIRES_IN=30d   # la web renueva sola; la sesión solo se cierra con "Salir" o tras 30 días sin abrirla
API_PORT=3000
CORS_ORIGIN=http://192.168.70.4:5173
```

Web build args:

```env
VITE_API_URL=http://192.168.70.4:3010/api/v1
VITE_WS_URL=ws://192.168.70.4:3010/ws
```

## Puente BACnet (aires acondicionados)

En el servidor corre en Docker: servicio `bacnet-bridge` del compose (perfil `agente-tec3`, imagen
`nodivo-bacnet-bridge`), con `network_mode: host` para hablar UDP 47808 con la LAN del edificio. Escucha
en el puerto 3099 con `BACNET_BRIDGE_TOKEN`; la API y el agente le llegan por `host.docker.internal:3099`.
Variables en el `.env`: `BACNET_INTERFACE` (192.168.70.4), `BACNET_BROADCAST_ADDRESS`,
`BACNET_KNOWN_DEVICES=10.3.0.11=9000` (el Who-Is no recibe respuesta del gateway, pero las lecturas y
escrituras unicast si; con el deviceId conocido se salta el Who-Is).

```bash
docker compose logs -f bacnet-bridge
docker compose restart bacnet-bridge
```

Solo un puente debe consultar el gateway (`10.3.0.11`) a la vez: no dejar otro en un PC de desarrollo.
En Windows (Docker Desktop) la red del host no llega a la LAN: ahi el puente se corre con
`node apps/bacnet-bridge/server.js`.

Hasta el 2026-12-01 corria fuera de Docker (servicio systemd); la unidad y su `bacnet-bridge.env` quedaron
en `~/backups/retirados-20261201/`.

## Agente Go TEC 3 (servidor)

Un solo agente, en Docker: servicio `agente-tec3` del compose. Detalle en [agente-tec3.md](./agente-tec3.md).
Los agentes nativos anteriores (`~/agente-go`, `~/agente-go-tec3-oficina`) y sus `@reboot` se retiraron el
2026-12-01; sus carpetas quedaron en `~/backups/retirados-20261201/`. Nada de este proyecto corre fuera de Docker.

Desde el 2026-12-09 corre con `AGENT_REMOTE_CONFIG: "true"`: su config (sección `gestion` + `loraGateway`) vive en la
API como config remota y los medidores Modbus de TEC 3 se agregan desde la web (Equipos → Descubrir y agregar,
agente `tec3`). La API acepta la sección `gestion` y enmascara sus contraseñas y el token del puente BACnet.

```bash
docker compose logs -f agente-tec3
```

## Pipeline del Contenedor API

```mermaid
flowchart LR
  S[Source] --> N[npm ci]
  N --> P[prisma generate]
  P --> B[nest build]
  B --> R[container start]
  R --> M[prisma migrate deploy]
  M --> Seed[prisma seed]
  Seed --> API[node apps/api/dist/src/main.js]
```

## Comandos Operativos

```bash
cd ~/siasa-iot-platform
docker-compose ps
docker-compose logs --tail=100 api
docker stats --no-stream
docker-compose restart api
docker-compose up -d --build
```

