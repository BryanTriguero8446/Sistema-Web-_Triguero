-- =============================================================================
--  DATOS DE DEMOSTRACION (solo para desarrollo y pruebas).
--  No ejecutar en produccion. Precios, stocks, rendimientos y tipos de cambio
--  son valores ilustrativos; la gerencia definira los reales.
--  Ejecutar despues de 01_esquema.sql y 02_datos_iniciales.sql.
-- =============================================================================
SET client_encoding = 'UTF8';
SET search_path TO triguero, public;
\set ON_ERROR_STOP on

BEGIN;

-- Usuarios de prueba (contrasenas temporales).
INSERT INTO usuario (id_rol, nombre_completo, username, password_hash)
SELECT r.id_rol, x.nombre, x.username, crypt(x.clave, gen_salt('bf', 10))
  FROM (VALUES ('VENDEDOR', 'Vendedor de prueba', 'vendedor', 'Vendedor2026*'),
               ('ASESOR',   'Asesor de prueba',   'asesor',   'Asesor2026*'),
               ('ALMACEN',  'Almacen de prueba',  'almacen',  'Almacen2026*')) AS x(rol, nombre, username, clave)
  JOIN rol r ON r.nombre = x.rol
ON CONFLICT (username) DO NOTHING;

-- Tarifas de transporte externo (valores de demostracion; minimo Bs 800).
INSERT INTO tarifa_transporte (destino, monto) VALUES
    ('Coroico', 1200), ('Caranavi', 1800), ('Chulumani', 1500), ('Viacha', 800)
ON CONFLICT (destino) DO NOTHING;

-- Tipo de cambio oficial (valores de demostracion).
INSERT INTO tipo_cambio (id_usuario, fecha, tipo, valor_compra, valor_venta, fuente, observacion)
SELECT u.id_usuario, x.fecha, 'OFICIAL', x.compra, x.venta, 'BCB', 'Dato de demostracion'
  FROM (VALUES (CURRENT_DATE - 1, 12.01::numeric, 12.03::numeric),
               (CURRENT_DATE,     12.05::numeric, 12.08::numeric)) AS x(fecha, compra, venta)
 CROSS JOIN usuario u
 WHERE u.username = 'admin'
ON CONFLICT DO NOTHING;

-- Productos. rendimiento = unidades de venta por m2 (M2) o por metro lineal (ML).
INSERT INTO producto (id_categoria, id_unidad, codigo, nombre, marca, moneda_referencia, afectado_tc,
                      stock_minimo, margen_utilidad, precio_venta, rendimiento, tipo_medida)
SELECT c.id_categoria, u.id_unidad, x.codigo, x.nombre, x.marca, x.moneda, x.afectado,
       x.minimo, x.margen, x.precio, x.rendimiento, x.tipo
  FROM (VALUES
    ('CEM-IP30', 'Cemento IP-30 50 kg',        'SOBOCE',  'Cemento',                'Bolsa',  'BOB', FALSE, 100, 12, 62.00, 0.4500, 'M2'),
    ('CEM-IP40', 'Cemento IP-40 50 kg',        'SOBOCE',  'Cemento',                'Bolsa',  'BOB', FALSE,  40, 12, 66.00, 0.4500, 'M2'),
    ('FIE-08',   'Fierro corrugado 8 mm', 'Importado', 'Fierro de construccion', 'Barra', 'USD', TRUE,  80, 15, 26.50, 0.0834, 'ML'),
    ('FIE-10',   'Fierro corrugado 10 mm','Importado', 'Fierro de construccion', 'Barra', 'USD', TRUE,  80, 15, 46.00, 0.0834, 'ML'),
    ('FIE-12',   'Fierro corrugado 12 mm','Importado', 'Fierro de construccion', 'Barra', 'USD', TRUE,  60, 15, 69.00, 0.0834, 'ML'),
    ('VIG-40',   'Vigueta pretensada 4 m',     'SOBOCE',  'Viguetas',               'Pieza',  'BOB', FALSE,  30, 12, 98.00, NULL,   NULL),
    ('EST-25',   'Estuco 25 kg',               'Duralit', 'Estuco',                 'Bolsa',  'BOB', FALSE,  20, 18, 48.50, 0.3500, 'M2'),
    ('HER-CAR',  'Carretilla 90 L',            'Truper',  'Herramientas',           'Pieza',  'USD', TRUE,    5, 25, 420.00, NULL,  NULL),
    ('HER-PAL',  'Pala punta redonda',         'INGCO',   'Herramientas',           'Pieza',  'USD', TRUE,   10, 25, 85.00, NULL,   NULL),
    ('PLO-T050', 'Tubo PVC 1/2" x 6 m',        'Plastiforte', 'Plomeria',           'Pieza',  'BOB', FALSE,  25, 20, 32.00, 0.1667, 'ML'),
    ('CER-DORM', 'Cerradura dormitorio',       'Truper',  'Cerraduras',             'Pieza',  'USD', TRUE,    8, 25, 145.00, NULL,  NULL)
  ) AS x(codigo, nombre, marca, categoria, unidad, moneda, afectado, minimo, margen, precio, rendimiento, tipo)
  JOIN categoria c ON c.nombre = x.categoria
  JOIN unidad_medida u ON u.nombre = x.unidad
ON CONFLICT (codigo) DO NOTHING;

-- Stock inicial mediante el Kardex (solo si el producto aun no tiene movimientos).
DO $$
DECLARE
    v_admin INTEGER := (SELECT id_usuario FROM usuario WHERE username = 'admin');
    r RECORD;
BEGIN
    FOR r IN
        SELECT p.id_producto, x.cantidad, x.costo
          FROM (VALUES ('CEM-IP30', 42, 55.00), ('CEM-IP40', 120, 58.50), ('FIE-08', 150, 23.00),
                       ('FIE-10', 95, 40.00), ('FIE-12', 18, 60.18), ('VIG-40', 85, 87.00),
                       ('EST-25', 15, 41.00), ('HER-CAR', 7, 336.00), ('HER-PAL', 24, 68.00),
                       ('PLO-T050', 60, 26.50), ('CER-DORM', 12, 116.00)) AS x(codigo, cantidad, costo)
          JOIN producto p ON p.codigo = x.codigo
         WHERE NOT EXISTS (SELECT 1 FROM movimiento_inventario m WHERE m.id_producto = p.id_producto)
    LOOP
        PERFORM fn_registrar_entrada(r.id_producto, v_admin, r.cantidad, r.costo, 'INICIAL', NULL, 'Inventario inicial (demo)');
    END LOOP;
END;
$$;

-- Clientes.
INSERT INTO cliente (tipo_cliente, nombre, ci_nit, telefono, direccion, destino_habitual,
                     credito_habilitado, dias_credito, limite_credito)
SELECT * FROM (VALUES
    ('FIJO',     'Constructora Illimani',  '4587123015', '71234567', 'Av. Juan Pablo II, El Alto', 'Los Yungas', TRUE, 3::smallint, 15000::numeric),
    ('FIJO',     'Ferreteria Coroico',     '6012345018', '72345678', 'Coroico, Nor Yungas',        'Los Yungas', TRUE, 3::smallint, 8000::numeric),
    ('EVENTUAL', 'Juan Mamani',            '6789012',    '73456789', NULL,                         NULL,         FALSE, 3::smallint, 0::numeric)
) AS x(tipo, nombre, ci, tel, dir, destino, credito, dias, limite)
WHERE NOT EXISTS (SELECT 1 FROM cliente c WHERE c.nombre = x.nombre);

COMMIT;

SELECT codigo, nombre, stock_actual, costo_promedio, precio_venta, rendimiento, tipo_medida
  FROM producto ORDER BY codigo;
