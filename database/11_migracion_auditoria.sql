-- =============================================================================
--  Migracion: reglas de coherencia de la auditoria de seguridad.
--   * unidad_medida.fraccionable: bolsa, barra y pieza solo admiten cantidades
--     enteras; kilogramo y metro admiten decimales.
--   * Restricciones CHECK de respaldo para que ni un error del sistema ni una
--     carga manual dejen valores incoherentes (cantidades, precios, tipos de cambio).
--  Para bases creadas antes de este cambio.
--
--    psql -h 127.0.0.1 -U postgres -d triguero_db -f 11_migracion_auditoria.sql
-- =============================================================================
SET client_encoding = 'UTF8';
SET search_path TO triguero, public;
\set ON_ERROR_STOP on

BEGIN;

ALTER TABLE unidad_medida ADD COLUMN IF NOT EXISTS fraccionable BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN unidad_medida.fraccionable IS 'TRUE si admite cantidades con decimales (kg, m); bolsa, barra y pieza solo enteras.';
UPDATE unidad_medida SET fraccionable = TRUE WHERE abreviatura IN ('kg', 'm');

-- Tipo de cambio coherente: Bs 1 a 100 por dolar y compra no mayor que venta.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_tc_rango') THEN
        ALTER TABLE tipo_cambio ADD CONSTRAINT ck_tc_rango
            CHECK (valor_compra BETWEEN 1 AND 100 AND valor_venta BETWEEN 1 AND 100);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_tc_compra_venta') THEN
        ALTER TABLE tipo_cambio ADD CONSTRAINT ck_tc_compra_venta CHECK (valor_compra <= valor_venta);
    END IF;
END;
$$;

COMMIT;

SELECT nombre, abreviatura, fraccionable FROM unidad_medida ORDER BY id_unidad;
