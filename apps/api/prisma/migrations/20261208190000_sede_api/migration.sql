-- API de la sede (JSON v1 / v2 como api-SIASA)
CREATE TABLE "sede_api_config" (
    "sede" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "publicada" BOOLEAN NOT NULL DEFAULT true,
    "permitirParam" BOOLEAN NOT NULL DEFAULT true,
    "incluirOffline" BOOLEAN,
    "responder503" BOOLEAN NOT NULL DEFAULT false,
    "edadMaxS" INTEGER NOT NULL DEFAULT 120,
    "campos" TEXT[],
    "grupos" TEXT[],
    "equipos" JSONB NOT NULL DEFAULT '{}',
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sede_api_config_pkey" PRIMARY KEY ("sede")
);

CREATE TABLE "sede_api_claves" (
    "id" TEXT NOT NULL,
    "sede" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "prefijo" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "creadaPor" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sede_api_claves_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sede_api_claves_keyHash_key" ON "sede_api_claves"("keyHash");
CREATE INDEX "sede_api_claves_sede_idx" ON "sede_api_claves"("sede");

CREATE TABLE "sede_api_cambios" (
    "id" TEXT NOT NULL,
    "sede" TEXT NOT NULL,
    "por" TEXT NOT NULL,
    "que" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sede_api_cambios_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "sede_api_cambios_sede_createdAt_idx" ON "sede_api_cambios"("sede", "createdAt");
