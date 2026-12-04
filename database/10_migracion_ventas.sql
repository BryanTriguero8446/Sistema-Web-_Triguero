-- =============================================================================
--  Migracion: punto de venta, compras, cuentas por cobrar/pagar y proyecciones.
--  Para bases creadas con una version anterior de 01_esquema.sql.
--
--    psql -U postgres -d triguero_db -f 10_migracion_ventas.sql
-- =============================================================================
SET client_encoding = 'UTF8';
SET search_path TO triguero, public;
\set ON_ERROR_STOP on

BEGIN;

-- Correlativos: VEN-aaaa-nnnnnn y CMP-aaaa-nnnnnn.
CREATE SEQUENCE IF NOT EXISTS seq_nro_venta;
CREATE SEQUENCE IF NOT EXISTS seq_nro_compra;

-- Numero interno de compra (nro_documento es el del proveedor) y motivo de anulacion.
ALTER TABLE compra ADD COLUMN IF NOT EXISTS nro_compra VARCHAR(20);
ALTER TABLE compra ADD COLUMN IF NOT EXISTS observacion VARCHAR(200);
ALTER TABLE venta  ADD COLUMN IF NOT EXISTS observacion VARCHAR(200);
UPDATE compra SET nro_compra = 'CMP-' || to_char(fecha_compra, 'YYYY') || '-' || lpad(id_compra::text, 6, '0')
 WHERE nro_compra IS NULL;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ux_compra_nro') THEN
        ALTER TABLE compra ADD CONSTRAINT ux_compra_nro UNIQUE (nro_compra);
    END IF;
    PERFORM setval('seq_nro_compra', GREATEST((SELECT COUNT(*) FROM compra), 1), (SELECT COUNT(*) FROM compra) > 0);
    PERFORM setval('seq_nro_venta', GREATEST((SELECT COUNT(*) FROM venta), 1), (SELECT COUNT(*) FROM venta) > 0);
END;
$$;

CREATE INDEX IF NOT EXISTS ix_venta_fecha        ON venta (fecha);
CREATE INDEX IF NOT EXISTS ix_compra_fecha       ON compra (fecha_compra);
CREATE INDEX IF NOT EXISTS ix_cxc_estado         ON cuenta_cobrar (estado, fecha_vencimiento);
CREATE INDEX IF NOT EXISTS ix_cxp_estado         ON cuenta_pagar (estado, fecha_vencimiento);
CREATE INDEX IF NOT EXISTS ix_pago_cliente_cxc   ON pago_cliente (id_cuenta_cobrar);
CREATE INDEX IF NOT EXISTS ix_pago_proveedor_cxp ON pago_proveedor (id_cuenta_pagar);

COMMIT;
