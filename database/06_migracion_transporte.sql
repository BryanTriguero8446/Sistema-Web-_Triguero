-- =============================================================================
--  Migracion: transporte en la cotizacion general (por medidas).
--  Para bases creadas con una version anterior de 01_esquema.sql.
--
--    psql -U postgres -d triguero_db -f 06_migracion_transporte.sql
-- =============================================================================
SET client_encoding = 'UTF8';
SET search_path TO triguero, public;
\set ON_ERROR_STOP on

BEGIN;

ALTER TABLE cotizacion ADD COLUMN IF NOT EXISTS costo_transporte NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE cotizacion ADD COLUMN IF NOT EXISTS detalle_transporte JSONB;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_cot_transporte') THEN
        ALTER TABLE cotizacion ADD CONSTRAINT ck_cot_transporte CHECK (costo_transporte >= 0);
    END IF;
END;
$$;

COMMIT;
