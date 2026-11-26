-- =============================================================================
--  Pruebas de las funciones del Kardex y de la vista v_ventas_semanales.
--  Se ejecutan dentro de una transaccion que se revierte al final:
--  no dejan datos en la base.
--
--    psql -U postgres -d triguero_db -f 03_pruebas_kardex.sql
-- =============================================================================
SET client_encoding = 'UTF8';
SET search_path TO triguero;
\set ON_ERROR_STOP on

BEGIN;

INSERT INTO producto (id_categoria, id_unidad, codigo, nombre, marca, moneda_referencia, afectado_tc)
SELECT c.id_categoria, u.id_unidad, 'PRB-001', 'Producto de prueba', 'PRUEBA', 'BOB', FALSE
  FROM categoria c, unidad_medida u
 WHERE c.nombre = 'Cemento' AND u.nombre = 'Bolsa';

INSERT INTO producto (id_categoria, id_unidad, codigo, nombre, marca, moneda_referencia, afectado_tc)
SELECT c.id_categoria, u.id_unidad, 'PRB-F12', 'Fierro 12 mm (prueba)', 'PRUEBA', 'USD', TRUE
  FROM categoria c, unidad_medida u
 WHERE c.nombre = 'Fierro de construccion' AND u.nombre = 'Barra';

DO $$
DECLARE
    v_admin INTEGER := (SELECT id_usuario FROM usuario WHERE username = 'admin');
    v_p1    INTEGER := (SELECT id_producto FROM producto WHERE codigo = 'PRB-001');
    v_p2    INTEGER := (SELECT id_producto FROM producto WHERE codigo = 'PRB-F12');
    v_cpp   NUMERIC;
    v_st    NUMERIC;
    v_val   NUMERIC;
    v_ok    BOOLEAN;
BEGIN
    -- Caso 1 (seccion 2.4.4): 100 u a Bs 50 + 100 u a Bs 60 => CPP = Bs 55
    PERFORM fn_registrar_entrada(v_p1, v_admin, 100, 50, 'INICIAL');
    SELECT costo_promedio INTO v_cpp FROM fn_registrar_entrada(v_p1, v_admin, 100, 60, 'COMPRA', 1);
    ASSERT v_cpp = 55, format('Caso 1: se esperaba CPP 55, se obtuvo %s', v_cpp);
    RAISE NOTICE 'Caso 1 OK  -> CPP = %', v_cpp;

    -- Caso 2: salida de 50 u, valorada a Bs 55; el CPP no cambia
    SELECT costo_unitario, saldo_cantidad, saldo_valorado INTO v_cpp, v_st, v_val
      FROM fn_registrar_salida(v_p1, v_admin, 50, 'VENTA', 1);
    ASSERT v_cpp = 55 AND v_st = 150 AND v_val = 8250,
           format('Caso 2: costo %s saldo %s valorado %s', v_cpp, v_st, v_val);
    RAISE NOTICE 'Caso 2 OK  -> salida a %, saldo %, valorado %', v_cpp, v_st, v_val;

    -- Caso 3 (seccion 4.4.4): 100 barras a Bs 55 + 200 barras a Bs 60,18 => Bs 58,45
    PERFORM fn_registrar_entrada(v_p2, v_admin, 100, 55.00, 'INICIAL');
    SELECT costo_promedio INTO v_cpp FROM fn_registrar_entrada(v_p2, v_admin, 200, 60.18, 'COMPRA', 2);
    ASSERT round(v_cpp, 2) = 58.45, format('Caso 3: se esperaba 58.45, se obtuvo %s', v_cpp);
    RAISE NOTICE 'Caso 3 OK  -> CPP = %', v_cpp;

    -- Caso 4 (RN-08): salida mayor al stock debe rechazarse
    v_ok := FALSE;
    BEGIN
        PERFORM fn_registrar_salida(v_p1, v_admin, 1000, 'VENTA', 2);
    EXCEPTION WHEN raise_exception THEN
        v_ok := TRUE;
        RAISE NOTICE 'Caso 4 OK  -> rechazado: %', SQLERRM;
    END;
    ASSERT v_ok, 'Caso 4: la salida mayor al stock no fue rechazada';

    -- Caso 5 (RN-15): ajuste sin motivo debe rechazarse
    v_ok := FALSE;
    BEGIN
        PERFORM fn_registrar_salida(v_p1, v_admin, 1, 'AJUSTE');
    EXCEPTION WHEN check_violation THEN
        v_ok := TRUE;
        RAISE NOTICE 'Caso 5 OK  -> ajuste sin motivo rechazado';
    END;
    ASSERT v_ok, 'Caso 5: el ajuste sin motivo no fue rechazado';

    -- Caso 6: el stock del producto coincide con el ultimo saldo del Kardex
    ASSERT (SELECT stock_actual FROM producto WHERE id_producto = v_p1) =
           (SELECT saldo_cantidad FROM movimiento_inventario
             WHERE id_producto = v_p1 ORDER BY id_movimiento DESC LIMIT 1),
           'Caso 6: stock y Kardex no coinciden';
    RAISE NOTICE 'Caso 6 OK  -> stock = saldo del Kardex';
END;
$$;

-- Caso 7: vista v_ventas_semanales (excluye anuladas y completa semanas con 0)
DO $$
DECLARE
    v_admin INTEGER := (SELECT id_usuario FROM usuario WHERE username = 'admin');
    v_p1    INTEGER := (SELECT id_producto FROM producto WHERE codigo = 'PRB-001');
    v_v1    INTEGER;
    v_v2    INTEGER;
    v_v3    INTEGER;
    v_n     INTEGER;
    v_cero  INTEGER;
BEGIN
    INSERT INTO venta (id_usuario, nro_venta, fecha, canal, tipo_pago, total, costo_total, utilidad)
    VALUES (v_admin, 'PRB-V1', date_trunc('week', now()) - INTERVAL '3 weeks' + INTERVAL '1 day',
            'MOSTRADOR', 'CONTADO', 700, 550, 150) RETURNING id_venta INTO v_v1;
    INSERT INTO venta (id_usuario, nro_venta, fecha, canal, tipo_pago, total, costo_total, utilidad)
    VALUES (v_admin, 'PRB-V2', date_trunc('week', now()) - INTERVAL '1 week' + INTERVAL '2 days',
            'WHATSAPP', 'CONTADO', 350, 275, 75) RETURNING id_venta INTO v_v2;
    INSERT INTO venta (id_usuario, nro_venta, fecha, canal, tipo_pago, total, costo_total, utilidad, estado)
    VALUES (v_admin, 'PRB-V3', date_trunc('week', now()) - INTERVAL '1 week' + INTERVAL '3 days',
            'MOSTRADOR', 'CONTADO', 70, 55, 15, 'ANULADA') RETURNING id_venta INTO v_v3;

    INSERT INTO detalle_venta (id_venta, id_producto, cantidad, precio_unitario, costo_unitario, subtotal) VALUES
        (v_v1, v_p1, 10, 70, 55, 700),
        (v_v2, v_p1,  5, 70, 55, 350),
        (v_v3, v_p1,  1, 70, 55,  70);

    SELECT COUNT(*), COUNT(*) FILTER (WHERE cantidad_vendida = 0)
      INTO v_n, v_cero
      FROM v_ventas_semanales WHERE id_producto = v_p1;

    ASSERT v_n = 4 AND v_cero = 2, format('Caso 7: semanas %s, en cero %s', v_n, v_cero);
    ASSERT (SELECT SUM(cantidad_vendida) FROM v_ventas_semanales WHERE id_producto = v_p1) = 15,
           'Caso 7: la vista incluye ventas anuladas';
    RAISE NOTICE 'Caso 7 OK  -> % semanas (% en cero), total 15 (anulada excluida)', v_n, v_cero;
END;
$$;

SELECT semana_inicio, semana_fin, cantidad_vendida, nro_ventas
  FROM v_ventas_semanales
 WHERE codigo = 'PRB-001'
 ORDER BY semana_inicio;

ROLLBACK;
