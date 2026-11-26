-- =============================================================================
--  Migracion: cotizacion de viguetas (tablas 25 a 28).
--  Para bases creadas con una version anterior de 01_esquema.sql.
--  Una base nueva no la necesita: 01_esquema.sql ya incluye estas tablas.
--
--    psql -U postgres -d triguero_db -f 05_migracion_viguetas.sql
-- =============================================================================
SET client_encoding = 'UTF8';
SET search_path TO triguero, public;
\set ON_ERROR_STOP on

BEGIN;

ALTER TABLE cotizacion ADD COLUMN IF NOT EXISTS tipo VARCHAR(10) NOT NULL DEFAULT 'GENERAL';
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_cot_tipo') THEN
        ALTER TABLE cotizacion ADD CONSTRAINT ck_cot_tipo CHECK (tipo IN ('GENERAL', 'VIGUETAS'));
    END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS empresa_prefabricado (
    id_empresa              SERIAL          PRIMARY KEY,
    nombre                  VARCHAR(40)     NOT NULL UNIQUE,
    descuento_vigueta       NUMERIC(5,4)    NOT NULL DEFAULT 0,
    precio_m3_plastoformo   NUMERIC(12,4)   NOT NULL DEFAULT 0,
    descuento_plastoformo   NUMERIC(5,4)    NOT NULL DEFAULT 0,
    activo                  BOOLEAN         NOT NULL DEFAULT TRUE,
    CONSTRAINT ck_emp_desc_vig  CHECK (descuento_vigueta BETWEEN 0 AND 1),
    CONSTRAINT ck_emp_desc_pla  CHECK (descuento_plastoformo BETWEEN 0 AND 1),
    CONSTRAINT ck_emp_m3        CHECK (precio_m3_plastoformo >= 0)
);

CREATE TABLE IF NOT EXISTS serie_vigueta (
    id_serie        SERIAL          PRIMARY KEY,
    id_empresa      INTEGER         NOT NULL REFERENCES empresa_prefabricado (id_empresa),
    serie           VARCHAR(20)     NOT NULL,
    precio_metro    NUMERIC(12,2)   NOT NULL,
    aceros          SMALLINT,
    activo          BOOLEAN         NOT NULL DEFAULT TRUE,
    CONSTRAINT ux_serie_empresa UNIQUE (id_empresa, serie),
    CONSTRAINT ck_serie_precio  CHECK (precio_metro > 0)
);

CREATE TABLE IF NOT EXISTS cotizacion_vigueta (
    id_cotizacion           INTEGER         PRIMARY KEY REFERENCES cotizacion (id_cotizacion) ON DELETE CASCADE,
    id_empresa_vigueta      INTEGER         REFERENCES empresa_prefabricado (id_empresa),
    id_empresa_plastoformo  INTEGER         REFERENCES empresa_prefabricado (id_empresa),
    descuento_vigueta       NUMERIC(5,4)    NOT NULL DEFAULT 0,
    descuento_plastoformo   NUMERIC(5,4)    NOT NULL DEFAULT 0,
    precio_m3               NUMERIC(12,4)   NOT NULL DEFAULT 0,
    precio_lista            NUMERIC(14,2)   NOT NULL,
    precio_fabrica          NUMERIC(14,2)   NOT NULL,
    adelanto_fabrica        NUMERIC(14,2)   NOT NULL DEFAULT 0,
    costo_transporte        NUMERIC(12,2)   NOT NULL DEFAULT 0,
    detalle_transporte      JSONB,
    cantidad_overoles       SMALLINT        NOT NULL DEFAULT 0,
    costo_overol            NUMERIC(10,2)   NOT NULL DEFAULT 55,
    costo_grua              NUMERIC(12,2)   NOT NULL DEFAULT 0,
    otros_gastos            NUMERIC(12,2)   NOT NULL DEFAULT 0,
    ganancia_estimada       NUMERIC(14,2)   NOT NULL DEFAULT 0,
    observacion             VARCHAR(300),
    CONSTRAINT ck_cv_desc       CHECK (descuento_vigueta BETWEEN 0 AND 1 AND descuento_plastoformo BETWEEN 0 AND 1),
    CONSTRAINT ck_cv_importes   CHECK (precio_lista >= 0 AND precio_fabrica >= 0 AND adelanto_fabrica >= 0
                                       AND costo_transporte >= 0 AND costo_overol >= 0 AND costo_grua >= 0
                                       AND otros_gastos >= 0 AND cantidad_overoles >= 0)
);

CREATE TABLE IF NOT EXISTS detalle_cotizacion_vigueta (
    id_detalle              SERIAL          PRIMARY KEY,
    id_cotizacion           INTEGER         NOT NULL REFERENCES cotizacion_vigueta (id_cotizacion) ON DELETE CASCADE,
    tipo_item               VARCHAR(12)     NOT NULL,
    serie                   VARCHAR(20),
    cantidad                NUMERIC(12,2)   NOT NULL,
    medida                  NUMERIC(8,2),
    alto                    NUMERIC(8,3),
    ancho                   NUMERIC(8,3),
    largo                   NUMERIC(8,3),
    metros_lineales         NUMERIC(12,2),
    precio_unitario         NUMERIC(12,4)   NOT NULL,
    subtotal_lista          NUMERIC(14,2)   NOT NULL,
    descuento               NUMERIC(5,4)    NOT NULL DEFAULT 0,
    subtotal_fabrica        NUMERIC(14,2)   NOT NULL,
    incremento              NUMERIC(14,2)   NOT NULL DEFAULT 0,
    subtotal_final          NUMERIC(14,2)   NOT NULL,
    precio_unitario_final   NUMERIC(12,4)   NOT NULL,
    CONSTRAINT ck_dcv_tipo      CHECK (tipo_item IN ('VIGUETA', 'PLASTOFORMO', 'CASETON')),
    CONSTRAINT ck_dcv_cantidad  CHECK (cantidad > 0),
    CONSTRAINT ck_dcv_vigueta   CHECK (tipo_item <> 'VIGUETA' OR (serie IS NOT NULL AND medida > 0)),
    CONSTRAINT ck_dcv_bloque    CHECK (tipo_item = 'VIGUETA' OR (alto > 0 AND ancho > 0 AND largo > 0))
);

CREATE INDEX IF NOT EXISTS ix_serie_empresa  ON serie_vigueta (id_empresa);
CREATE INDEX IF NOT EXISTS ix_dcv_cotizacion ON detalle_cotizacion_vigueta (id_cotizacion);
CREATE INDEX IF NOT EXISTS ix_cot_tipo       ON cotizacion (tipo);

\ir catalogo_viguetas.sql

COMMIT;

SELECT e.nombre, e.descuento_vigueta, e.precio_m3_plastoformo, COUNT(s.id_serie) AS series
  FROM empresa_prefabricado e LEFT JOIN serie_vigueta s ON s.id_empresa = e.id_empresa
 GROUP BY e.id_empresa ORDER BY e.id_empresa;
