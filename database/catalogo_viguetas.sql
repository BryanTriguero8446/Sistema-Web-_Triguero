-- =============================================================================
--  Catalogo de prefabricados (tomado de la hoja PRECIOS de PAGOS_VIGUETAS.xlsx)
--  Fabricas con su descuento y precio por m3, y precio por metro de cada serie.
--  SOBOPRET: lista de precios de la planta Sempertegui - La Paz (series S,
--  rango de largo por serie y tipos de complemento con su propio descuento).
--  El administrador puede actualizar estos valores desde el sistema.
--  Idempotente: puede ejecutarse varias veces.
-- =============================================================================
SET search_path TO triguero, public;

INSERT INTO empresa_prefabricado (nombre, descuento_vigueta, precio_m3_plastoformo, descuento_plastoformo) VALUES
    ('SOBOPRET',      0.3135, 380.0000, 0.3684),
    ('ISOCRET',       0.2800, 300.0000, 0.2800),
    ('HORPRITEC',     0.0000, 200.0000, 0.0000),
    ('PREFORTE',      0.0000, 160.0000, 0.0000),
    ('SOBOPRETPROV',  0.0000, 357.5432, 0.0000)
ON CONFLICT (nombre) DO NOTHING;

-- SOBOPRET (Sempertegui - La Paz): precio de lista por metro, aceros y rango de largo (m).
INSERT INTO serie_vigueta (id_empresa, serie, precio_metro, aceros, rango_min, rango_max)
SELECT e.id_empresa, x.serie, x.precio, x.aceros, x.rmin, x.rmax
  FROM (VALUES
    ('S 330', 34.50, 3, 1.00, 4.00), ('S 440', 36.00, 4, 3.80, 5.10),
    ('S 550', 38.00, 5, 1.00, 6.00), ('S 606', 37.50, 6, 1.00, 4.50),
    ('S 624', 39.00, 6, 4.60, 5.50), ('S 734', 41.00, 7, 5.50, 6.00),
    ('S 770', 44.00, 7, 5.50, 7.50)
  ) AS x(serie, precio, aceros, rmin, rmax)
  JOIN empresa_prefabricado e ON e.nombre = 'SOBOPRET'
ON CONFLICT (id_empresa, serie) DO NOTHING;

-- SOBOPRET: tipos de complemento (precio de lista por m3 y descuento de fabrica).
-- El precio general de la empresa es el del complemento mas barato (2E).
INSERT INTO complemento_prefabricado (id_empresa, nombre, precio_m3, descuento)
SELECT e.id_empresa, x.nombre, x.precio, x.descuento
  FROM (VALUES
    ('COMPLEMENTO 2E',  380.00, 0.368421),
    ('COMPLEMENTO 10N', 400.00, 0.3500),
    ('CASETON 10P',     450.00, 0.377778)
  ) AS x(nombre, precio, descuento)
  JOIN empresa_prefabricado e ON e.nombre = 'SOBOPRET'
ON CONFLICT (id_empresa, nombre) DO NOTHING;

INSERT INTO serie_vigueta (id_empresa, serie, precio_metro, aceros)
SELECT e.id_empresa, x.serie, x.precio, x.aceros
  FROM (VALUES
    ('ISOCRET',   'SERIE300', 23.60, 2), ('ISOCRET',  'SERIE400', 24.80, 3),
    ('ISOCRET',   'SERIE500', 25.80, 4), ('ISOCRET',  'SERIE600', 26.80, 5),
    ('ISOCRET',   'SERIE700', 30.10, 6), ('ISOCRET',  'SERIE800', 35.00, 7),
    ('HORPRITEC', 'H300',     17.00, 3), ('HORPRITEC', 'H400',    17.50, 4),
    ('HORPRITEC', 'H500',     18.00, 5), ('HORPRITEC', 'H600',    19.00, 6)
  ) AS x(empresa, serie, precio, aceros)
  JOIN empresa_prefabricado e ON e.nombre = x.empresa
ON CONFLICT (id_empresa, serie) DO NOTHING;
