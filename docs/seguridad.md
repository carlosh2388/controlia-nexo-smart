# Seguridad y respaldos

Cómo está protegida la plataforma, qué claves usa, cómo se cambian y cómo se respalda y restaura la base.
Aplica al servidor central (192.168.70.4 en pruebas) y sirve de guía para cada servidor de sede.

## Resumen

| Tema | Cómo está hoy |
| --- | --- |
| Sesión de usuarios | JWT de 15 min + token de renovación de 7 días (guardado como hash en la base) |
| Contraseñas | bcrypt (costo 12); la respuesta tarda lo mismo exista o no el usuario |
| Fuerza bruta | 5 fallos por usuario o por IP bloquean el inicio de sesión 15 min (respuesta 429) |
| Permisos | Todas las rutas exigen sesión o API key; roles `admin`, `operator`, `viewer`, `agent` |
| Datos de entrada | `ValidationPipe` global: rechaza campos que no estén en el DTO |
| Cabeceras HTTP | API: `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`. Web: `nosniff`, `SAMEORIGIN`, `Permissions-Policy`, sin versión de nginx |
| Puertos internos | Postgres, Redis y MQTT solo en `127.0.0.1` (no se ven desde la red) |
| Redis | Con clave (`REDIS_PASSWORD`) |
| Base de datos | Usuario `siasa` con clave propia (`POSTGRES_PASSWORD`) |
| Secretos de equipos | Tokens de Home Assistant y llaves eWeLink nunca se devuelven por la API |
| Claves de sedes Gravix | Cifradas con AES-256-GCM (`GRAVIX_KEYS_SECRET`) |
| Respaldos | Diario a las 02:30, 14 días (ver abajo) |
| Logs | Tope de 50 MB x 5 archivos por contenedor |

## Roles

| Rol | Puede |
| --- | --- |
| `admin` | Todo: usuarios, dispositivos, áreas, planos, API keys, automatizaciones |
| `operator` | Ver y mandar órdenes a los equipos (encender, apagar, clima) |
| `viewer` | Solo ver |
| `agent` | Solo lo que usa un Agente Go: `/devices/agent-sync`, su configuración remota (`/agents/...`) y el plan y las órdenes de gestión (`/gestion/...`) |

Las pruebas `apps/api/test/roles.guard.spec.ts` comprueban que un `viewer` o un `agent` no pueden hacer
acciones de otro rol.

## Variables secretas (`.env` del servidor, nunca en git)

| Variable | Para qué | Cómo generarla |
| --- | --- | --- |
| `JWT_ACCESS_SECRET` | Firma de las sesiones | `openssl rand -hex 32` |
| `JWT_REFRESH_SECRET` | Firma de los tokens de renovación | `openssl rand -hex 32` |
| `GRAVIX_KEYS_SECRET` | Llave que cifra las claves de consulta de las sedes Gravix | Ver nota |
| `POSTGRES_PASSWORD` | Clave del usuario `siasa` de la base | `openssl rand -hex 24` |
| `REDIS_PASSWORD` | Clave de Redis | `openssl rand -hex 24` |
| `BACNET_BRIDGE_TOKEN` | Token del puente BACnet | `openssl rand -hex 24` |
| `AGENTE_TEC3_API_KEY`, `CENTRAL_CLAVE`, `LORAWAN_MQTT_PASSWORD` | Accesos de agentes y servicios externos | Los da cada sistema |

Al arrancar en producción la API escribe un error en el log si `JWT_*` son de ejemplo o tienen menos de
32 caracteres.

**Nota sobre `GRAVIX_KEYS_SECRET`:** si no existe, la API usa `JWT_ACCESS_SECRET` para cifrar las claves de
las sedes. Antes de cambiar `JWT_ACCESS_SECRET` hay que copiar su valor actual a `GRAVIX_KEYS_SECRET`; si no,
el central deja de poder consultar las sedes. En 192.168.70.4 ya está separada (2026-12-01).

## Cambiar claves

```bash
cd ~/siasa-iot-platform
# 1. Sesiones (todos tendrán que iniciar sesión de nuevo; agentes y API keys no se ven afectados)
#    editar .env -> JWT_ACCESS_SECRET y JWT_REFRESH_SECRET con openssl rand -hex 32
# 2. Base de datos: primero en Postgres, después en el .env
docker exec -it siasa-iot-platform-postgres-1 psql -U siasa -d siasa_iot -c "ALTER USER siasa WITH PASSWORD 'NUEVA';"
#    editar .env -> POSTGRES_PASSWORD=NUEVA
# 3. Aplicar
docker compose up -d
docker compose ps   # todo debe quedar (healthy)
```

`POSTGRES_PASSWORD` en el compose solo se usa al crear una base nueva; en una base existente la clave se
cambia con `ALTER USER`.

## Puertos

| Puerto | Servicio | Abierto a |
| --- | --- | --- |
| 5443 | Web HTTPS (y `/api`, `/ws` por el mismo puerto) | Red |
| 5173 | Web HTTP (redirige a 5443) | Red |
| 3010 | API directa (agentes, MCP, integraciones con API key) | Red |
| 55432 (servidor) / 5432 (local) | Postgres | Solo el propio equipo |
| 6379 | Redis | Solo el propio equipo |
| 1883 | Mosquitto interno | Solo el propio equipo |

Para entrar a la base desde otra PC se usa un túnel SSH:
`ssh -L 55432:127.0.0.1:55432 api@192.168.70.4` y conectar a `localhost:55432`.

El puerto de Postgres del servidor sale de `docker-compose.override.yml` (solo en el servidor).

## Respaldos

- Script: `~/bin/respaldo-siasa.sh` (cron diario a las 02:30, usuario `api`).
- Archivos: `~/backups/siasa_iot-diario-AAAAMMDD-HHMM.dump` (formato `pg_dump -Fc`), se borran a los 14 días.
- Bitácora: `~/backups/respaldo.log`.
- Recomendado: copiar los respaldos a otro equipo o disco una vez por semana (hoy quedan en el mismo
  servidor).

Respaldo manual:

```bash
docker exec siasa-iot-platform-postgres-1 sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > respaldo.dump
```

Restaurar (detiene la escritura de la API mientras tanto):

```bash
docker compose stop api agente-tec3
docker exec -i siasa-iot-platform-postgres-1 sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --disable-triggers' < respaldo.dump
docker compose up -d
```

La base usa TimescaleDB: `pg_dump` avisa de llaves circulares en `continuous_agg`; es normal y por eso la
restauración usa `--disable-triggers`.

## Pendiente / recomendado

- Cambiar la contraseña del usuario `admin` desde **Usuarios y permisos** (la actual es corta).
- Certificado HTTPS firmado por la CA del IGSS (hoy es autofirmado). Con uno firmado se puede activar HSTS.
- Mosquitto interno sin usuario: aceptable porque solo escucha en `127.0.0.1` y la red de Docker; si se
  abre a la red, activar `password_file`.
- Copia de los respaldos fuera del servidor.
- Revisar dependencias con `npm audit` y `govulncheck` en cada versión.
