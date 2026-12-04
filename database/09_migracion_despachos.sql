-- =============================================================================
--  Migracion: despachos de pedidos validados.
--  Para bases creadas con una version anterior de 01_esquema.sql.
--
--    psql -U postgres -d triguero_db -f 09_migracion_despachos.sql
-- =============================================================================
SET client_encoding = 'UTF8';
SET search_path TO triguero, public;
\set ON_ERROR_STOP on

BEGIN;

ALTER TABLE despacho ALTER COLUMN id_venta DROP NOT NULL;
ALTER TABLE despacho ADD COLUMN IF NOT EXISTS id_pedido INTEGER;
ALTER TABLE despacho ADD COLUMN IF NOT EXISTS observacion VARCHAR(200);
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_despacho_pedido') THEN
        ALTER TABLE despacho ADD CONSTRAINT fk_despacho_pedido FOREIGN KEY (id_pedido) REFERENCES pedido (id_pedido);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_despacho_origen') THEN
        ALTER TABLE despacho ADD CONSTRAINT ck_despacho_origen CHECK (id_venta IS NOT NULL OR id_pedido IS NOT NULL);
    END IF;
END;
$$;
CREATE INDEX IF NOT EXISTS ix_despacho_pedido ON despacho (id_pedido);

COMMIT;
