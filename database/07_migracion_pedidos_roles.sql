-- =============================================================================
--  Migracion: rol ASESOR, transporte externo, pedidos con adelantos/pagos y
--  aceros en el detalle de viguetas (tablas 29 a 31).
--  Para bases creadas con una version anterior de 01_esquema.sql.
--
--    psql -U postgres -d triguero_db -f 07_migracion_pedidos_roles.sql
-- =============================================================================
SET client_encoding = 'UTF8';
SET search_path TO triguero, public;
\set ON_ERROR_STOP on

BEGIN;

-- Roles (RBAC).
INSERT INTO rol (nombre, descripcion) VALUES
    ('ASESOR', 'Asesor comercial: monitoreo, cartera, pagos, cobros, adelantos y validacion de pedidos')
ON CONFLICT (nombre) DO NOTHING;
UPDATE rol SET descripcion = 'Acceso total: configuracion, precios, usuarios y reportes gerenciales' WHERE nombre = 'ADMINISTRADOR';
UPDATE rol SET descripcion = 'Solo cotizaciones y solicitudes de pedido; sin historial de ventas ni cobros' WHERE nombre = 'VENDEDOR';

-- Aceros por vigueta (para el PDF).
ALTER TABLE detalle_cotizacion_vigueta ADD COLUMN IF NOT EXISTS aceros SMALLINT;
UPDATE detalle_cotizacion_vigueta d
   SET aceros = s.aceros
  FROM cotizacion_vigueta cv
  JOIN serie_vigueta s ON s.id_empresa = cv.id_empresa_vigueta
 WHERE d.id_cotizacion = cv.id_cotizacion AND d.tipo_item = 'VIGUETA' AND s.serie = d.serie AND d.aceros IS NULL;

-- 29. tarifa_transporte
CREATE TABLE IF NOT EXISTS tarifa_transporte (
    id_tarifa       SERIAL          PRIMARY KEY,
    destino         VARCHAR(80)     NOT NULL UNIQUE,
    monto           NUMERIC(12,2)   NOT NULL,
    activo          BOOLEAN         NOT NULL DEFAULT TRUE,
    CONSTRAINT ck_tarifa_minima CHECK (monto >= 800)
);

CREATE SEQUENCE IF NOT EXISTS seq_nro_pedido;

-- 30. pedido
CREATE TABLE IF NOT EXISTS pedido (
    id_pedido           SERIAL          PRIMARY KEY,
    nro_pedido          VARCHAR(20)     NOT NULL UNIQUE,
    id_cotizacion       INTEGER         NOT NULL UNIQUE REFERENCES cotizacion (id_cotizacion),
    id_cliente          INTEGER         NOT NULL REFERENCES cliente (id_cliente),
    id_usuario          INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    id_usuario_valida   INTEGER         REFERENCES usuario (id_usuario),
    fecha_solicitud     TIMESTAMP       NOT NULL DEFAULT NOW(),
    fecha_validacion    TIMESTAMP,
    total               NUMERIC(14,2)   NOT NULL,
    total_pagado        NUMERIC(14,2)   NOT NULL DEFAULT 0,
    saldo               NUMERIC(14,2)   NOT NULL,
    estado              VARCHAR(15)     NOT NULL DEFAULT 'SOLICITADO',
    observacion         VARCHAR(300),
    CONSTRAINT ck_pedido_importes CHECK (total > 0 AND total_pagado >= 0 AND saldo >= 0
                                         AND total_pagado + saldo = total),
    CONSTRAINT ck_pedido_estado   CHECK (estado IN ('SOLICITADO', 'VALIDADO', 'ANULADO')),
    CONSTRAINT ck_pedido_valida   CHECK (estado <> 'VALIDADO' OR id_usuario_valida IS NOT NULL)
);

-- 31. pago_pedido
CREATE TABLE IF NOT EXISTS pago_pedido (
    id_pago_pedido  SERIAL          PRIMARY KEY,
    id_pedido       INTEGER         NOT NULL REFERENCES pedido (id_pedido),
    id_usuario      INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    fecha           TIMESTAMP       NOT NULL DEFAULT NOW(),
    tipo            VARCHAR(10)     NOT NULL,
    monto           NUMERIC(14,2)   NOT NULL,
    metodo          VARCHAR(15)     NOT NULL,
    referencia      VARCHAR(50),
    CONSTRAINT ck_pp_tipo     CHECK (tipo IN ('ADELANTO', 'PAGO')),
    CONSTRAINT ck_ppe_monto   CHECK (monto > 0),
    CONSTRAINT ck_ppe_metodo  CHECK (metodo IN ('EFECTIVO', 'TRANSFERENCIA', 'QR'))
);

CREATE INDEX IF NOT EXISTS ix_pedido_estado  ON pedido (estado, fecha_solicitud);
CREATE INDEX IF NOT EXISTS ix_pedido_usuario ON pedido (id_usuario);
CREATE INDEX IF NOT EXISTS ix_pago_pedido    ON pago_pedido (id_pedido);

COMMIT;
