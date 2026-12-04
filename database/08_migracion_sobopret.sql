-- =============================================================================
--  Migracion: lista de precios SOBOPRET (Sempertegui - La Paz).
--   * Series S 330 a S 770 con aceros y rango de largo; se eliminan las series
--     anteriores de SOBOPRET (las cotizaciones guardan la serie como texto, asi
--     que las cotizaciones antiguas no cambian).
--   * Descuento de viguetas 31,35 %.
--   * Tipos de complemento con su propio precio por m3 y descuento
--     (tabla complemento_prefabricado). El precio general de la empresa queda
--     en el complemento mas barato (2E: Bs 380 por m3, 36,84 %).
--  Para bases creadas antes de este cambio. Una base nueva no la necesita.
--
--    psql -h 127.0.0.1 -U postgres -d triguero_db -f 08_migracion_sobopret.sql
-- =============================================================================
SET client_encoding = 'UTF8';
SET search_path TO triguero, public;
\set ON_ERROR_STOP on

BEGIN;

-- 1. Estructura -----------------------------------------------------------------
ALTER TABLE serie_vigueta ADD COLUMN IF NOT EXISTS rango_min NUMERIC(5,2);
ALTER TABLE serie_vigueta ADD COLUMN IF NOT EXISTS rango_max NUMERIC(5,2);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_serie_rango') THEN
        ALTER TABLE serie_vigueta ADD CONSTRAINT ck_serie_rango
            CHECK (rango_min IS NULL OR rango_max IS NULL OR rango_min <= rango_max);
    END IF;
END;
$$;
COMMENT ON COLUMN serie_vigueta.rango_min IS 'Largo minimo recomendado por la fabrica (m); NULL = sin rango.';
COMMENT ON COLUMN serie_vigueta.rango_max IS 'Largo maximo recomendado por la fabrica (m); NULL = sin rango.';

CREATE TABLE IF NOT EXISTS complemento_prefabricado (
    id_complemento  SERIAL          PRIMARY KEY,
    id_empresa      INTEGER         NOT NULL REFERENCES empresa_prefabricado (id_empresa),
    nombre          VARCHAR(30)     NOT NULL,
    precio_m3       NUMERIC(12,4)   NOT NULL,
    descuento       NUMERIC(7,6)    NOT NULL DEFAULT 0,
    activo          BOOLEAN         NOT NULL DEFAULT TRUE,
    CONSTRAINT ux_complemento_empresa UNIQUE (id_empresa, nombre),
    CONSTRAINT ck_comp_precio   CHECK (precio_m3 > 0),
    CONSTRAINT ck_comp_desc     CHECK (descuento BETWEEN 0 AND 1)
);
COMMENT ON TABLE complemento_prefabricado IS 'Tipos de complemento (plastoformo / caseton) con su precio de lista por m3 y descuento de fabrica.';
CREATE INDEX IF NOT EXISTS ix_complemento_empresa ON complemento_prefabricado (id_empresa);
-- Descuento con 6 decimales para que el precio con descuento sea exacto (240, 260, 280).
ALTER TABLE complemento_prefabricado ALTER COLUMN descuento TYPE NUMERIC(7,6);

ALTER TABLE detalle_cotizacion_vigueta ADD COLUMN IF NOT EXISTS complemento VARCHAR(30);
COMMENT ON COLUMN detalle_cotizacion_vigueta.aceros IS 'Aceros por vigueta de la serie al cotizar.';
COMMENT ON COLUMN detalle_cotizacion_vigueta.complemento IS 'Tipo de complemento del plastoformo o caseton (NULL = precio general de la empresa).';

-- 2. Datos de SOBOPRET ----------------------------------------------------------
UPDATE empresa_prefabricado
   SET descuento_vigueta = 0.3135, precio_m3_plastoformo = 380.0000, descuento_plastoformo = 0.3684
 WHERE nombre = 'SOBOPRET';

DELETE FROM serie_vigueta s
 USING empresa_prefabricado e
 WHERE e.id_empresa = s.id_empresa AND e.nombre = 'SOBOPRET'
   AND s.serie NOT IN ('S 330', 'S 440', 'S 550', 'S 606', 'S 624', 'S 734', 'S 770');

INSERT INTO serie_vigueta (id_empresa, serie, precio_metro, aceros, rango_min, rango_max)
SELECT e.id_empresa, x.serie, x.precio, x.aceros, x.rmin, x.rmax
  FROM (VALUES
    ('S 330', 34.50, 3, 1.00, 4.00), ('S 440', 36.00, 4, 3.80, 5.10),
    ('S 550', 38.00, 5, 1.00, 6.00), ('S 606', 37.50, 6, 1.00, 4.50),
    ('S 624', 39.00, 6, 4.60, 5.50), ('S 734', 41.00, 7, 5.50, 6.00),
    ('S 770', 44.00, 7, 5.50, 7.50)
  ) AS x(serie, precio, aceros, rmin, rmax)
  JOIN empresa_prefabricado e ON e.nombre = 'SOBOPRET'
ON CONFLICT (id_empresa, serie) DO UPDATE
   SET precio_metro = EXCLUDED.precio_metro, aceros = EXCLUDED.aceros,
       rango_min = EXCLUDED.rango_min, rango_max = EXCLUDED.rango_max, activo = TRUE;

INSERT INTO complemento_prefabricado (id_empresa, nombre, precio_m3, descuento)
SELECT e.id_empresa, x.nombre, x.precio, x.descuento
  FROM (VALUES
    ('COMPLEMENTO 2E',  380.00, 0.368421),
    ('COMPLEMENTO 10N', 400.00, 0.3500),
    ('CASETON 10P',     450.00, 0.377778)
  ) AS x(nombre, precio, descuento)
  JOIN empresa_prefabricado e ON e.nombre = 'SOBOPRET'
ON CONFLICT (id_empresa, nombre) DO UPDATE
   SET precio_m3 = EXCLUDED.precio_m3, descuento = EXCLUDED.descuento, activo = TRUE;

COMMIT;

-- Verificacion
SELECT s.serie, s.aceros, s.rango_min, s.rango_max, s.precio_metro,
       ROUND(s.precio_metro * (1 - e.descuento_vigueta), 2) AS precio_fabrica
  FROM serie_vigueta s JOIN empresa_prefabricado e ON e.id_empresa = s.id_empresa
 WHERE e.nombre = 'SOBOPRET' ORDER BY s.precio_metro;
SELECT c.nombre, c.precio_m3, c.descuento, ROUND(c.precio_m3 * (1 - c.descuento), 2) AS precio_fabrica
  FROM complemento_prefabricado c JOIN empresa_prefabricado e ON e.id_empresa = c.id_empresa
 WHERE e.nombre = 'SOBOPRET' ORDER BY c.precio_m3;
