-- =============================================================================
--  Datos iniciales (catalogos base y usuario administrador)
--  Ejecutar despues de 01_esquema.sql
-- =============================================================================
SET client_encoding = 'UTF8';
SET search_path TO triguero, public;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;

INSERT INTO rol (nombre, descripcion) VALUES
    ('ADMINISTRADOR', 'Acceso total: configuracion, precios, usuarios y reportes gerenciales'),
    ('ASESOR',        'Asesor comercial: monitoreo, cartera, pagos, cobros, adelantos y validacion de pedidos'),
    ('VENDEDOR',      'Solo cotizaciones y solicitudes de pedido; sin historial de ventas ni cobros'),
    ('ALMACEN',       'Recepcion de compras, despachos, ajustes de inventario y Kardex');

INSERT INTO categoria (nombre, descripcion) VALUES
    ('Cemento',                 'Cemento portland en bolsa'),
    ('Fierro de construccion',  'Barras de acero corrugado'),
    ('Viguetas',                'Viguetas pretensadas'),
    ('Estuco',                  'Estuco y yeso'),
    ('Herramientas',            'Herramientas manuales y electricas'),
    ('Plomeria',                'Tuberias y accesorios de plomeria'),
    ('Cerraduras',              'Cerraduras y chapas');

INSERT INTO unidad_medida (nombre, abreviatura, fraccionable) VALUES
    ('Bolsa',      'bol', FALSE),
    ('Barra',      'bar', FALSE),
    ('Pieza',      'pza', FALSE),
    ('Kilogramo',  'kg',  TRUE),
    ('Metro',      'm',   TRUE);

-- Usuario administrador inicial.
-- Contrasena temporal: Admin2026*  (cambiarla en el primer inicio de sesion).
-- Hash BCrypt ($2a$, costo 10) compatible con BCryptPasswordEncoder de Spring Security.
INSERT INTO usuario (id_rol, nombre_completo, username, password_hash)
SELECT r.id_rol, 'Administrador del sistema', 'admin', public.crypt('Admin2026*', public.gen_salt('bf', 10))
  FROM rol r
 WHERE r.nombre = 'ADMINISTRADOR';

-- Catalogo de viguetas, plastoformo y casetones.
\ir catalogo_viguetas.sql
