# Puente HTTP -> BACnet/IP (aires del TEC 3). En el servidor Linux corre en Docker con la red del
# servidor (network_mode: host) para hablar UDP 47808 con la LAN del edificio. En Windows (Docker
# Desktop) eso no funciona: ahi se sigue corriendo con "node server.js" fuera de Docker.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js ./
USER node
ENV NODE_OPTIONS=--max-old-space-size=256
CMD ["node", "server.js"]
