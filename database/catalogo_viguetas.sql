-- =============================================================================
--  Catalogo de prefabricados (tomado de la hoja PRECIOS de PAGOS_VIGUETAS.xlsx)
--  Fabricas con su descuento y precio por m3, y precio por metro de cada serie.
--  El administrador puede actualizar estos valores desde el sistema.
--  Idempotente: puede ejecutarse varias veces.
-- =============================================================================
SET search_path TO triguero, public;

INSERT INTO empresa_prefabricado (nombre, descuento_vigueta, precio_m3_plastoformo, descuento_plastoformo) VALUES
    ('SOBOPRET',      0.3200, 357.5432, 0.2440),
    ('ISOCRET',       0.2800, 300.0000, 0.2800),
    ('HORPRITEC',     0.0000, 200.0000, 0.0000),
    ('PREFORTE',      0.0000, 160.0000, 0.0000),
    ('SOBOPRETPROV',  0.0000, 357.5432, 0.0000)
ON CONFLICT (nombre) DO NOTHING;

INSERT INTO serie_vigueta (id_empresa, serie, precio_metro, aceros)
SELECT e.id_empresa, x.serie, x.precio, x.aceros
  FROM (VALUES
    ('SOBOPRET',  'VT10',     28.20, 2), ('SOBOPRET', 'VT20',     28.70, 3),
    ('SOBOPRET',  'VT30',     32.30, 4), ('SOBOPRET', 'VT40',     34.30, 5),
    ('SOBOPRET',  'VT50',     36.30, 6), ('SOBOPRET', 'VT60',     38.40, 7),
    ('SOBOPRET',  'SERIE300', 23.60, 2), ('SOBOPRET', 'SERIE400', 24.80, 3),
    ('SOBOPRET',  'SERIE500', 25.80, 4), ('SOBOPRET', 'SERIE600', 26.80, 5),
    ('SOBOPRET',  'SERIE700', 30.10, 6), ('SOBOPRET', 'SERIE800', 35.00, 7),
    ('SOBOPRET',  'H300',     17.00, 3), ('SOBOPRET', 'H400',     17.50, 4),
    ('SOBOPRET',  'H500',     18.00, 5), ('SOBOPRET', 'H600',     19.00, 6),
    ('ISOCRET',   'SERIE300', 23.60, 2), ('ISOCRET',  'SERIE400', 24.80, 3),
    ('ISOCRET',   'SERIE500', 25.80, 4), ('ISOCRET',  'SERIE600', 26.80, 5),
    ('ISOCRET',   'SERIE700', 30.10, 6), ('ISOCRET',  'SERIE800', 35.00, 7),
    ('HORPRITEC', 'H300',     17.00, 3), ('HORPRITEC', 'H400',    17.50, 4),
    ('HORPRITEC', 'H500',     18.00, 5), ('HORPRITEC', 'H600',    19.00, 6)
  ) AS x(empresa, serie, precio, aceros)
  JOIN empresa_prefabricado e ON e.nombre = x.empresa
ON CONFLICT (id_empresa, serie) DO NOTHING;
