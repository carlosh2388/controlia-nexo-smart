CREATE TABLE "planos_sede" (
    "id" TEXT NOT NULL,
    "sede" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "datos" JSONB NOT NULL,
    "imagen" BYTEA NOT NULL,
    "tipoImagen" TEXT NOT NULL,
    "usuario" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "planos_sede_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "planos_sede_sede_version_key" ON "planos_sede"("sede", "version");
