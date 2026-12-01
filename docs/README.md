# Nodivo-SIASA

Nodivo-SIASA (antes ControlIA Nexo Smart) es una plataforma IoT para controlar, visualizar y automatizar dispositivos de un edificio. El proyecto esta organizado como monorepo Node.js con una API NestJS, una aplicacion web React/Vite y servicios Docker para Postgres, Redis y Mosquitto.

## Contenido

- **[Arquitectura general con Agente Go (diagrama completo y bitácora)](./arquitectura-general.md)**
- [Arquitectura de la API y adaptadores de TEC 3](./architecture.md)
- [Centro de mando, permisos y red por fases](./centro-de-mando.md)
- [Agentes Go: manual](./agentes-go-manual.md)
- **[Seguridad, claves y respaldos](./seguridad.md)**
- [Despliegue](./deployment.md)
- [API](./api.md)
- [Base de Datos](./database.md)
- [Frontend](./frontend.md)
- [Automatizaciones](./automations.md)
- [Operaciones](./operations.md)
- **[Gravix: arquitectura de la solución implementada](./gravix-arquitectura.md)**
- **[Referencia de la API: los 97 endpoints, autenticación, WebSocket y paso de consultas](./api-referencia.md)**
- **[Gravix de sede: diseño para producción (un Gravix local por sede, reemplazo del AS-P)](./gravix-sede.md)**
- [Piloto Gravix: bitácora y comparativo](./piloto-gravix.md)
- [Servidor MCP (consultas de Claude a la API, solo lectura)](../apps/mcp/README.md)
- Procedimientos paso a paso: [Agente Go](./procedimientos/agente-go.md), [Integrar sede IGSS](./procedimientos/sede-igss.md), [Eventos de sede](./procedimientos/eventos-sede.md)

## Resumen Tecnico

| Capa | Tecnologia | Rol |
| --- | --- | --- |
| Web | React 18, Vite, Tailwind, React Query, Zustand | Panel de control, vista de edificio, automatizaciones |
| API | NestJS 10, Fastify, Prisma, JWT | Autenticacion, dispositivos, areas, reglas, comandos |
| Tiempo real | WebSocket `ws` | Notifica cambios de estado al frontend |
| Cola | BullMQ + Redis | Despacho asincrono de comandos |
| Datos | PostgreSQL 16 + TimescaleDB 2.31 | Usuarios, dispositivos, estados, reglas, areas; historial de energia (`readings`) y huecos |
| Broker | Mosquitto MQTT | Mensajeria de dispositivos MQTT/Zigbee2MQTT |
| Runtime | Docker Compose | Ejecucion local/servidor |

## URLs por Defecto

- Web: `http://localhost:5173`
- API interna: `http://localhost:3010/api/v1`
- WebSocket: `ws://localhost:3010/ws`
- Postgres: `localhost:5432` (solo desde el propio equipo)
- Redis: `localhost:6379` (solo desde el propio equipo)
- MQTT: `localhost:1883` (solo desde el propio equipo)

En el servidor SIASA usado durante el despliegue:

- Web: `http://192.168.70.4:5173`
- API: `http://192.168.70.4:3010/api/v1`

