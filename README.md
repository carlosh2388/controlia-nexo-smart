# Nodivo-SIASA (plataforma IoT y Gravix)

Plataforma para monitorear, controlar y automatizar los equipos de los edificios y sedes del IGSS:
energía (medidores ION7400/PM2130, generadores, ATS), clima (aires BACnet), iluminación y vidrios
(Home Assistant), sensores de ambiente LoRaWAN y Modbus. Incluye el centro de mando de todas las sedes,
la Vista de Edificio en 3D, los Agentes Go que leen cada sede y el asistente Gravix.

| Parte | Carpeta | Tecnología |
| --- | --- | --- |
| API | `apps/api` | NestJS 10 + Fastify, Prisma, PostgreSQL 16 + TimescaleDB, Redis (BullMQ), WebSocket |
| Web | `apps/web` | React 18, Vite, Tailwind, React Query, Zustand |
| Agente Go | `apps/Agente_Go` | Go 1.24: lee Modbus, LoRaWAN, BACnet, MQTT y Home Assistant en cada sede |
| Puente BACnet | `apps/bacnet-bridge` | Node (bacstack), corre en el host |
| Servidor MCP | `apps/mcp` | Consultas de solo lectura a la API |

## Arranque local

Requisitos: Docker Desktop (Compose v2) y Node 22+.

```bash
npm install
docker compose up -d --build     # postgres, redis, mosquitto, api, web
docker compose ps                # todos deben quedar (healthy)
```

- Web: <http://localhost:5173>
- API: <http://localhost:3010/api/v1>
- WebSocket: `ws://localhost:3010/ws`

El usuario inicial es `admin` con la clave de `SEED_ADMIN_PASSWORD` (`apps/api/.env`). Cámbiela al entrar.

> La copia local puede tener equipos reales del TEC 3: una orden desde ahí enciende o apaga el equipo de verdad.

## Revisión antes de publicar

```bash
npm run typecheck --workspace apps/api
npm test --workspace apps/api          # pruebas de la API (node:test)
npm run build --workspace apps/web     # tipos + compilación de la web
cd apps/Agente_Go && go vet ./... && go test ./...
```

GitHub Actions corre lo mismo en cada push a `main` o `dev-iot` (`.github/workflows/ci.yml`).

## Publicar en el servidor

Ver [docs/deployment.md](./docs/deployment.md). En corto: copiar los archivos cambiados, luego
`docker compose build <servicio>` y `docker compose up -d --no-deps <servicio>`. Las claves van solo en el
`.env` del servidor: ver [docs/seguridad.md](./docs/seguridad.md).

## Documentación

Todo está en [`docs/`](./docs/README.md). Lo más usado:

- [Arquitectura general](./docs/arquitectura-general.md)
- [Seguridad y respaldos](./docs/seguridad.md)
- [Despliegue](./docs/deployment.md) y [Operaciones](./docs/operations.md)
- [Referencia de la API](./docs/api-referencia.md)
- [Frontend y Vista de Edificio 3D](./docs/frontend.md)
- [Centro de mando](./docs/centro-de-mando.md)
- [Agentes Go](./docs/agentes-go-manual.md) y [Agente TEC 3](./docs/agente-tec3.md)
- [Gravix de sede](./docs/gravix-sede.md)
- [Planos 3D de sedes nuevas](./tools/planos-sede/README.md)
