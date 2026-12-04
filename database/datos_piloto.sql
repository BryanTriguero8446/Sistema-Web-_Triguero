-- =============================================================================
--  DATOS PILOTO para demostrar las proyecciones de demanda.
--
--  Genera 52 semanas de ventas ficticias (tendencia + temporada + ruido) para
--  los productos activos. SOLO para una base de demostración: el script se
--  detiene si se ejecuta en la base real triguero_db.
--
--  Uso (PowerShell, desde la carpeta del proyecto):
--    $env:PGPASSWORD="..."
--    psql -h 127.0.0.1 -U postgres -c "DROP DATABASE IF EXISTS triguero_demo"
--    psql -h 127.0.0.1 -U postgres -c "CREATE DATABASE triguero_demo ENCODING 'UTF8'"
--    pg_dump -h 127.0.0.1 -U postgres triguero_db | psql -h 127.0.0.1 -U postgres -q -d triguero_demo
--    psql -h 127.0.0.1 -U postgres -d triguero_demo -f database/datos_piloto.sql
--
--  Las ventas piloto se numeran PIL-aaaa-nnnnnn y no mueven el Kardex ni el
--  stock (son historial para el modelo). Para quitarlas, ver el final del archivo.
-- =============================================================================
SET client_encoding = 'UTF8';
SET search_path TO triguero, public;
\set ON_ERROR_STOP on

DO $$
BEGIN
    IF current_database() = 'triguero_db' THEN
        RAISE EXCEPTION 'datos_piloto.sql no se ejecuta en la base real (triguero_db). Use una copia, p. ej. triguero_demo.';
    END IF;
    IF EXISTS (SELECT 1 FROM venta WHERE nro_venta LIKE 'PIL-%') THEN
        RAISE EXCEPTION 'Esta base ya tiene datos piloto. Quítelos primero (ver el final del archivo).';
    END IF;
END;
$$;

BEGIN;

SELECT setseed(0.42);   -- resultados reproducibles

DO $$
DECLARE
    semanas     CONSTANT int := 52;
    v_usuario   int;
    v_clientes  int[];
    v_canales   text[] := ARRAY['MOSTRADOR', 'MOSTRADOR', 'TELEFONO', 'WHATSAPP'];
    s           int;          -- semanas hacia atras (52 .. 1)
    k           int;          -- venta dentro de la semana
    t           int;          -- indice de tiempo (0 .. 51)
    lunes       date;
    id_v        int;
    n           int := 0;
    prod        record;
    demanda     numeric;
    cant        numeric;
    precio      numeric;
    costo       numeric;
BEGIN
    SELECT u.id_usuario INTO v_usuario
      FROM usuario u JOIN rol r ON r.id_rol = u.id_rol
     WHERE r.nombre = 'ADMINISTRADOR' AND u.activo ORDER BY u.id_usuario LIMIT 1;
    SELECT array_agg(id_cliente) INTO v_clientes FROM cliente WHERE activo;

    FOR s IN REVERSE semanas..1 LOOP
        t := semanas - s;
        lunes := date_trunc('week', CURRENT_DATE)::date - s * 7;
        -- Tres ventas por semana (lunes, miercoles y viernes).
        FOR k IN 0..2 LOOP
            n := n + 1;
            INSERT INTO venta (id_cliente, id_usuario, nro_venta, fecha, canal, tipo_pago,
                               total, costo_total, utilidad, estado)
            VALUES (CASE WHEN random() < 0.5 OR v_clientes IS NULL THEN NULL
                         ELSE v_clientes[1 + floor(random() * array_length(v_clientes, 1))::int] END,
                    v_usuario,
                    'PIL-' || to_char(lunes, 'YYYY') || '-' || lpad(n::text, 6, '0'),
                    lunes + k * 2 + time '09:30' + (random() * interval '8 hours'),
                    v_canales[1 + floor(random() * 4)::int], 'CONTADO', 0, 0, 0, 'DESPACHADA')
            RETURNING id_venta INTO id_v;

            FOR prod IN SELECT id_producto, precio_venta, costo_promedio
                          FROM producto WHERE activo ORDER BY id_producto LOOP
                -- Demanda semanal: base por producto, crecimiento ~0,6 %/semana,
                -- temporada de construccion (pico en invierno seco) y ruido.
                demanda := (15 + (prod.id_producto % 7) * 9)
                           * (1 + 0.006 * t)
                           * (1 + 0.25 * sin(2 * pi() * (t + prod.id_producto) / 26.0))
                           * (0.85 + random() * 0.30);
                cant := round((demanda / 3)::numeric, 2);
                CONTINUE WHEN cant <= 0;
                precio := GREATEST(prod.precio_venta, 1);
                costo  := CASE WHEN prod.costo_promedio > 0 THEN prod.costo_promedio ELSE precio * 0.8 END;
                INSERT INTO detalle_venta (id_venta, id_producto, cantidad, precio_unitario, costo_unitario, subtotal)
                VALUES (id_v, prod.id_producto, cant, precio, round(costo, 4), round(cant * precio, 2));
            END LOOP;

            UPDATE venta v
               SET total = x.total, costo_total = x.costo, utilidad = x.total - x.costo
              FROM (SELECT COALESCE(SUM(subtotal), 0) AS total,
                           round(COALESCE(SUM(costo_unitario * cantidad), 0), 2) AS costo
                      FROM detalle_venta WHERE id_venta = id_v) x
             WHERE v.id_venta = id_v;
        END LOOP;
    END LOOP;
    RAISE NOTICE 'Datos piloto: % ventas en % semanas.', n, semanas;
END;
$$;

COMMIT;

-- Resumen: semanas de historial por producto (minimo 26 para proyectar).
SELECT codigo, producto, COUNT(*) AS semanas, round(AVG(cantidad_vendida), 2) AS promedio_semanal
  FROM v_ventas_semanales
 WHERE semana_inicio < date_trunc('week', CURRENT_DATE)
 GROUP BY codigo, producto ORDER BY codigo;

-- -----------------------------------------------------------------------------
-- Para quitar los datos piloto (en la base de demostración):
--   DELETE FROM triguero.detalle_venta WHERE id_venta IN
--     (SELECT id_venta FROM triguero.venta WHERE nro_venta LIKE 'PIL-%');
--   DELETE FROM triguero.venta WHERE nro_venta LIKE 'PIL-%';
-- -----------------------------------------------------------------------------
