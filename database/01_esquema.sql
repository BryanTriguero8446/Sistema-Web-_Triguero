-- =============================================================================
--  ANEXO D - Script de creacion de la base de datos
--  Sistema web de gestion comercial y operativa - Distribuidora Triguero
--  SGBD: PostgreSQL 15 o superior
--
--  Contenido:
--    1. Esquema triguero
--    2. 31 tablas (seguridad, catalogo, terceros, cambio, compras, ventas,
--       inventario, cuentas, precios, prediccion, auditoria, viguetas y pedidos)
--    3. Indices de apoyo
--    4. Funciones del Kardex: fn_registrar_entrada y fn_registrar_salida
--    5. Vista v_ventas_semanales
--
--  Uso:
--    psql -U postgres -c "CREATE DATABASE triguero_db ENCODING 'UTF8'"
--    psql -U postgres -d triguero_db -f 01_esquema.sql
-- =============================================================================

SET client_encoding = 'UTF8';

DROP SCHEMA IF EXISTS triguero CASCADE;
CREATE SCHEMA triguero;
SET search_path TO triguero;

-- =============================================================================
-- 1. SEGURIDAD
-- =============================================================================

-- 1. rol
CREATE TABLE rol (
    id_rol          SERIAL          PRIMARY KEY,
    nombre          VARCHAR(40)     NOT NULL UNIQUE,
    descripcion     VARCHAR(150)
);
COMMENT ON TABLE rol IS 'Roles de acceso al sistema (control basado en roles).';

-- 2. usuario
CREATE TABLE usuario (
    id_usuario      SERIAL          PRIMARY KEY,
    id_rol          INTEGER         NOT NULL REFERENCES rol (id_rol),
    nombre_completo VARCHAR(100)    NOT NULL,
    username        VARCHAR(40)     NOT NULL UNIQUE,
    password_hash   VARCHAR(255)    NOT NULL,
    telefono        VARCHAR(20),
    activo          BOOLEAN         NOT NULL DEFAULT TRUE,
    fecha_creacion  TIMESTAMP       NOT NULL DEFAULT NOW(),
    ultimo_acceso   TIMESTAMP
);
COMMENT ON TABLE usuario IS 'Personas autorizadas para operar el sistema.';
COMMENT ON COLUMN usuario.password_hash IS 'Resumen (hash) BCrypt de la contrasena.';

-- =============================================================================
-- 2. CATALOGO
-- =============================================================================

-- 3. categoria
CREATE TABLE categoria (
    id_categoria    SERIAL          PRIMARY KEY,
    nombre          VARCHAR(60)     NOT NULL UNIQUE,
    descripcion     VARCHAR(150)
);
COMMENT ON TABLE categoria IS 'Agrupacion de productos.';

-- 4. unidad_medida
CREATE TABLE unidad_medida (
    id_unidad       SERIAL          PRIMARY KEY,
    nombre          VARCHAR(30)     NOT NULL UNIQUE,
    abreviatura     VARCHAR(10)     NOT NULL,
    fraccionable    BOOLEAN         NOT NULL DEFAULT FALSE
);
COMMENT ON TABLE unidad_medida IS 'Unidades de comercializacion.';
COMMENT ON COLUMN unidad_medida.fraccionable IS 'TRUE si admite cantidades con decimales (kg, m); bolsa, barra y pieza solo enteras.';

-- 5. producto
CREATE TABLE producto (
    id_producto         SERIAL          PRIMARY KEY,
    id_categoria        INTEGER         NOT NULL REFERENCES categoria (id_categoria),
    id_unidad           INTEGER         NOT NULL REFERENCES unidad_medida (id_unidad),
    codigo              VARCHAR(20)     NOT NULL UNIQUE,
    nombre              VARCHAR(100)    NOT NULL,
    marca               VARCHAR(50),
    moneda_referencia   CHAR(3)         NOT NULL DEFAULT 'BOB',
    afectado_tc         BOOLEAN         NOT NULL DEFAULT FALSE,
    stock_actual        NUMERIC(12,2)   NOT NULL DEFAULT 0,
    stock_minimo        NUMERIC(12,2)   NOT NULL DEFAULT 0,
    costo_promedio      NUMERIC(12,4)   NOT NULL DEFAULT 0,
    costo_reposicion    NUMERIC(12,4),
    margen_utilidad     NUMERIC(5,2)    NOT NULL DEFAULT 0,
    precio_venta        NUMERIC(12,2)   NOT NULL DEFAULT 0,
    rendimiento         NUMERIC(10,4),
    tipo_medida         VARCHAR(10),
    activo              BOOLEAN         NOT NULL DEFAULT TRUE,
    CONSTRAINT ck_producto_moneda       CHECK (moneda_referencia IN ('BOB', 'USD')),
    CONSTRAINT ck_producto_stock        CHECK (stock_actual >= 0),
    CONSTRAINT ck_producto_stock_min    CHECK (stock_minimo >= 0),
    CONSTRAINT ck_producto_costo        CHECK (costo_promedio >= 0),
    CONSTRAINT ck_producto_margen       CHECK (margen_utilidad >= 0),
    CONSTRAINT ck_producto_precio       CHECK (precio_venta >= 0),
    CONSTRAINT ck_producto_rendimiento  CHECK (rendimiento IS NULL OR rendimiento > 0),
    CONSTRAINT ck_producto_tipo_medida  CHECK (tipo_medida IS NULL OR tipo_medida IN ('M2', 'ML', 'UNIDAD'))
);
COMMENT ON TABLE producto IS 'Catalogo de materiales con existencias, costo promedio y precio vigente.';
COMMENT ON COLUMN producto.stock_actual IS 'Solo se modifica mediante fn_registrar_entrada / fn_registrar_salida.';
COMMENT ON COLUMN producto.costo_promedio IS 'Costo promedio ponderado vigente (Bs). Solo lo modifican las funciones del Kardex.';

-- =============================================================================
-- 3. TERCEROS
-- =============================================================================

-- 6. proveedor
CREATE TABLE proveedor (
    id_proveedor    SERIAL          PRIMARY KEY,
    razon_social    VARCHAR(120)    NOT NULL,
    nit             VARCHAR(20)     UNIQUE,
    tipo            VARCHAR(20)     NOT NULL,
    contacto        VARCHAR(100),
    telefono        VARCHAR(20),
    direccion       VARCHAR(200),
    moneda_habitual CHAR(3)         NOT NULL DEFAULT 'BOB',
    activo          BOOLEAN         NOT NULL DEFAULT TRUE,
    CONSTRAINT ck_proveedor_tipo    CHECK (tipo IN ('FABRICA', 'IMPORTADORA')),
    CONSTRAINT ck_proveedor_moneda  CHECK (moneda_habitual IN ('BOB', 'USD'))
);
COMMENT ON TABLE proveedor IS 'Fabricas e importadoras que abastecen a la distribuidora.';

-- 7. cliente
CREATE TABLE cliente (
    id_cliente          SERIAL          PRIMARY KEY,
    tipo_cliente        VARCHAR(10)     NOT NULL,
    nombre              VARCHAR(120)    NOT NULL,
    ci_nit              VARCHAR(20),
    telefono            VARCHAR(20),
    direccion           VARCHAR(200),
    destino_habitual    VARCHAR(100),
    credito_habilitado  BOOLEAN         NOT NULL DEFAULT FALSE,
    dias_credito        SMALLINT        NOT NULL DEFAULT 3,
    limite_credito      NUMERIC(12,2)   DEFAULT 0,
    activo              BOOLEAN         NOT NULL DEFAULT TRUE,
    CONSTRAINT ck_cliente_tipo      CHECK (tipo_cliente IN ('FIJO', 'EVENTUAL')),
    CONSTRAINT ck_cliente_dias      CHECK (dias_credito BETWEEN 0 AND 3),           -- RN-10
    CONSTRAINT ck_cliente_limite    CHECK (limite_credito IS NULL OR limite_credito >= 0),
    CONSTRAINT ck_cliente_credito   CHECK (credito_habilitado = FALSE OR tipo_cliente = 'FIJO') -- RN-10
);
COMMENT ON TABLE cliente IS 'Clientes fijos y eventuales.';

-- =============================================================================
-- 4. TIPO DE CAMBIO
-- =============================================================================

-- 8. tipo_cambio
CREATE TABLE tipo_cambio (
    id_tipo_cambio  SERIAL          PRIMARY KEY,
    id_usuario      INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    fecha           DATE            NOT NULL,
    tipo            VARCHAR(20)     NOT NULL,
    valor_compra    NUMERIC(10,4)   NOT NULL,
    valor_venta     NUMERIC(10,4)   NOT NULL,
    fuente          VARCHAR(100)    NOT NULL,
    observacion     VARCHAR(200),
    CONSTRAINT ck_tc_tipo           CHECK (tipo IN ('OFICIAL', 'REFERENCIAL', 'NEGOCIADO')),
    CONSTRAINT ck_tc_valor_compra   CHECK (valor_compra > 0),
    CONSTRAINT ck_tc_valor_venta    CHECK (valor_venta > 0),
    -- Coherencia: Bs 1 a 100 por dolar y compra no mayor que venta.
    CONSTRAINT ck_tc_rango          CHECK (valor_compra BETWEEN 1 AND 100 AND valor_venta BETWEEN 1 AND 100),
    CONSTRAINT ck_tc_compra_venta   CHECK (valor_compra <= valor_venta)
);
COMMENT ON TABLE tipo_cambio IS 'Registro historico de cotizaciones del dolar.';
-- Un solo tipo de cambio OFICIAL por fecha.
CREATE UNIQUE INDEX ux_tc_oficial_fecha ON tipo_cambio (fecha) WHERE tipo = 'OFICIAL';

-- =============================================================================
-- 5. COMPRAS
-- =============================================================================

-- 9. compra
-- Correlativo interno de compra (CMP-aaaa-nnnnnn).
CREATE SEQUENCE seq_nro_compra;

CREATE TABLE compra (
    id_compra           SERIAL          PRIMARY KEY,
    nro_compra          VARCHAR(20)     UNIQUE,
    id_proveedor        INTEGER         NOT NULL REFERENCES proveedor (id_proveedor),
    id_usuario          INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    id_tipo_cambio      INTEGER         REFERENCES tipo_cambio (id_tipo_cambio),
    nro_documento       VARCHAR(30),
    fecha_compra        DATE            NOT NULL,
    fecha_recepcion     DATE,
    moneda              CHAR(3)         NOT NULL,
    tc_aplicado         NUMERIC(10,4)   NOT NULL DEFAULT 1,
    subtotal_origen     NUMERIC(14,2)   NOT NULL,
    costo_transporte    NUMERIC(12,2)   NOT NULL DEFAULT 0,
    otros_costos        NUMERIC(12,2)   NOT NULL DEFAULT 0,
    total_bs            NUMERIC(14,2)   NOT NULL,
    condicion_pago      VARCHAR(15)     NOT NULL,
    estado              VARCHAR(15)     NOT NULL DEFAULT 'PENDIENTE',
    observacion         VARCHAR(200),
    CONSTRAINT ck_compra_moneda     CHECK (moneda IN ('BOB', 'USD')),
    CONSTRAINT ck_compra_tc         CHECK (tc_aplicado > 0),
    CONSTRAINT ck_compra_tc_usd     CHECK (moneda = 'BOB' OR id_tipo_cambio IS NOT NULL),   -- RN-04
    CONSTRAINT ck_compra_tc_bob     CHECK (moneda = 'USD' OR tc_aplicado = 1),
    CONSTRAINT ck_compra_importes   CHECK (subtotal_origen >= 0 AND costo_transporte >= 0
                                           AND otros_costos >= 0 AND total_bs >= 0),
    CONSTRAINT ck_compra_condicion  CHECK (condicion_pago IN ('ANTICIPADO', 'CONTADO', 'CREDITO')),
    CONSTRAINT ck_compra_estado     CHECK (estado IN ('PENDIENTE', 'RECIBIDA', 'ANULADA')),
    CONSTRAINT ck_compra_recepcion  CHECK (estado <> 'RECIBIDA' OR fecha_recepcion IS NOT NULL)
);
COMMENT ON TABLE compra IS 'Cabecera de las adquisiciones a proveedores.';
COMMENT ON COLUMN compra.tc_aplicado IS 'Tipo de cambio congelado en la operacion (RN-05).';

-- 10. detalle_compra
CREATE TABLE detalle_compra (
    id_detalle_compra       SERIAL          PRIMARY KEY,
    id_compra               INTEGER         NOT NULL REFERENCES compra (id_compra) ON DELETE CASCADE,
    id_producto             INTEGER         NOT NULL REFERENCES producto (id_producto),
    cantidad                NUMERIC(12,2)   NOT NULL,
    precio_unitario_origen  NUMERIC(12,4)   NOT NULL,
    costo_adicional_unit    NUMERIC(12,4)   NOT NULL DEFAULT 0,
    costo_unitario_bs       NUMERIC(12,4)   NOT NULL,
    subtotal_bs             NUMERIC(14,2)   NOT NULL,
    CONSTRAINT ck_dc_cantidad   CHECK (cantidad > 0),
    CONSTRAINT ck_dc_precios    CHECK (precio_unitario_origen >= 0 AND costo_adicional_unit >= 0
                                       AND costo_unitario_bs >= 0 AND subtotal_bs >= 0),
    CONSTRAINT ux_dc_producto   UNIQUE (id_compra, id_producto)
);
COMMENT ON TABLE detalle_compra IS 'Productos incluidos en cada compra.';

-- =============================================================================
-- 6. COTIZACIONES Y VENTAS
-- =============================================================================

-- 11. cotizacion
-- Correlativo del numero de cotizacion (COT-aaaa-nnnnnn).
CREATE SEQUENCE seq_nro_cotizacion;

CREATE TABLE cotizacion (
    id_cotizacion   SERIAL          PRIMARY KEY,
    id_cliente      INTEGER         REFERENCES cliente (id_cliente),
    id_usuario      INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    nro_cotizacion  VARCHAR(20)     NOT NULL UNIQUE,
    fecha           TIMESTAMP       NOT NULL DEFAULT NOW(),
    fecha_validez   DATE            NOT NULL DEFAULT (CURRENT_DATE + 3),            -- RN-13
    total           NUMERIC(14,2)   NOT NULL,
    estado          VARCHAR(15)     NOT NULL DEFAULT 'PENDIENTE',
    tipo            VARCHAR(10)     NOT NULL DEFAULT 'GENERAL',
    costo_transporte    NUMERIC(12,2)   NOT NULL DEFAULT 0,
    detalle_transporte  JSONB,
    CONSTRAINT ck_cot_tipo      CHECK (tipo IN ('GENERAL', 'VIGUETAS')),
    CONSTRAINT ck_cot_transporte CHECK (costo_transporte >= 0),
    CONSTRAINT ck_cot_total     CHECK (total >= 0),
    CONSTRAINT ck_cot_validez   CHECK (fecha_validez >= fecha::date),
    CONSTRAINT ck_cot_estado    CHECK (estado IN ('PENDIENTE', 'ACEPTADA', 'RECHAZADA', 'VENCIDA', 'CONVERTIDA'))
);
COMMENT ON TABLE cotizacion IS 'Propuestas economicas entregadas a clientes.';

-- 12. detalle_cotizacion
CREATE TABLE detalle_cotizacion (
    id_detalle_cotizacion   SERIAL          PRIMARY KEY,
    id_cotizacion           INTEGER         NOT NULL REFERENCES cotizacion (id_cotizacion) ON DELETE CASCADE,
    id_producto             INTEGER         NOT NULL REFERENCES producto (id_producto),
    tipo_medida             VARCHAR(10)     NOT NULL,
    medida_solicitada       NUMERIC(12,2),
    cantidad                NUMERIC(12,2)   NOT NULL,
    precio_unitario         NUMERIC(12,2)   NOT NULL,
    subtotal                NUMERIC(14,2)   NOT NULL,
    CONSTRAINT ck_dcot_tipo     CHECK (tipo_medida IN ('M2', 'ML', 'UNIDAD')),
    CONSTRAINT ck_dcot_medida   CHECK (tipo_medida = 'UNIDAD' OR medida_solicitada > 0),
    CONSTRAINT ck_dcot_cantidad CHECK (cantidad > 0),
    CONSTRAINT ck_dcot_importes CHECK (precio_unitario >= 0 AND subtotal >= 0)
);
COMMENT ON TABLE detalle_cotizacion IS 'Lineas de la cotizacion con el calculo por medidas (RN-12).';

-- 13. venta
-- Correlativo del numero de venta (VEN-aaaa-nnnnnn).
CREATE SEQUENCE seq_nro_venta;

CREATE TABLE venta (
    id_venta        SERIAL          PRIMARY KEY,
    id_cliente      INTEGER         REFERENCES cliente (id_cliente),
    id_usuario      INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    id_cotizacion   INTEGER         UNIQUE REFERENCES cotizacion (id_cotizacion),
    nro_venta       VARCHAR(20)     NOT NULL UNIQUE,
    fecha           TIMESTAMP       NOT NULL DEFAULT NOW(),
    canal           VARCHAR(15)     NOT NULL,
    tipo_pago       VARCHAR(15)     NOT NULL,
    descuento       NUMERIC(12,2)   NOT NULL DEFAULT 0,
    total           NUMERIC(14,2)   NOT NULL,
    costo_total     NUMERIC(14,2)   NOT NULL,
    utilidad        NUMERIC(14,2)   NOT NULL,
    estado          VARCHAR(15)     NOT NULL DEFAULT 'REGISTRADA',
    observacion     VARCHAR(200),
    CONSTRAINT ck_venta_canal       CHECK (canal IN ('MOSTRADOR', 'TELEFONO', 'WHATSAPP')),
    CONSTRAINT ck_venta_pago        CHECK (tipo_pago IN ('CONTADO', 'CREDITO', 'TRANSFERENCIA')),
    CONSTRAINT ck_venta_credito     CHECK (tipo_pago <> 'CREDITO' OR id_cliente IS NOT NULL),
    CONSTRAINT ck_venta_importes    CHECK (descuento >= 0 AND total >= 0 AND costo_total >= 0),
    CONSTRAINT ck_venta_utilidad    CHECK (utilidad = total - costo_total),
    CONSTRAINT ck_venta_estado      CHECK (estado IN ('REGISTRADA', 'DESPACHADA', 'ANULADA'))
);
COMMENT ON TABLE venta IS 'Cabecera de las ventas realizadas. Las anuladas no se eliminan (RN-16).';

-- 14. detalle_venta
CREATE TABLE detalle_venta (
    id_detalle_venta    SERIAL          PRIMARY KEY,
    id_venta            INTEGER         NOT NULL REFERENCES venta (id_venta) ON DELETE CASCADE,
    id_producto         INTEGER         NOT NULL REFERENCES producto (id_producto),
    cantidad            NUMERIC(12,2)   NOT NULL,
    precio_unitario     NUMERIC(12,2)   NOT NULL,
    costo_unitario      NUMERIC(12,4)   NOT NULL,
    subtotal            NUMERIC(14,2)   NOT NULL,
    CONSTRAINT ck_dv_cantidad   CHECK (cantidad > 0),
    CONSTRAINT ck_dv_importes   CHECK (precio_unitario >= 0 AND costo_unitario >= 0 AND subtotal >= 0)
);
COMMENT ON TABLE detalle_venta IS 'Productos vendidos con su costo al momento de la venta (RN-09).';

-- 15. despacho
CREATE TABLE despacho (
    id_despacho         SERIAL          PRIMARY KEY,
    id_venta            INTEGER         REFERENCES venta (id_venta),
    id_pedido           INTEGER,        -- FK a pedido (se agrega despues de crear la tabla pedido)
    id_usuario          INTEGER         REFERENCES usuario (id_usuario),
    fecha_programada    DATE            NOT NULL,
    fecha_entrega       TIMESTAMP,
    destino             VARCHAR(150)    NOT NULL,
    vehiculo            VARCHAR(50),
    estado              VARCHAR(15)     NOT NULL DEFAULT 'PROGRAMADO',
    observacion         VARCHAR(200),
    CONSTRAINT ck_despacho_estado   CHECK (estado IN ('PROGRAMADO', 'EN_RUTA', 'ENTREGADO', 'CANCELADO')),
    CONSTRAINT ck_despacho_entrega  CHECK (estado <> 'ENTREGADO' OR fecha_entrega IS NOT NULL),
    CONSTRAINT ck_despacho_origen   CHECK (id_venta IS NOT NULL OR id_pedido IS NOT NULL)
);
COMMENT ON TABLE despacho IS 'Entrega fisica de la mercaderia de una venta o de un pedido validado.';

-- =============================================================================
-- 7. INVENTARIO (KARDEX)
-- =============================================================================

-- 16. movimiento_inventario
CREATE TABLE movimiento_inventario (
    id_movimiento   BIGSERIAL       PRIMARY KEY,
    id_producto     INTEGER         NOT NULL REFERENCES producto (id_producto),
    id_usuario      INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    fecha           TIMESTAMP       NOT NULL DEFAULT NOW(),
    tipo            VARCHAR(10)     NOT NULL,
    origen          VARCHAR(20)     NOT NULL,
    id_documento    INTEGER,
    cantidad        NUMERIC(12,2)   NOT NULL,
    costo_unitario  NUMERIC(12,4)   NOT NULL,
    saldo_cantidad  NUMERIC(12,2)   NOT NULL,
    costo_promedio  NUMERIC(12,4)   NOT NULL,
    saldo_valorado  NUMERIC(14,2)   NOT NULL,
    motivo          VARCHAR(200),
    CONSTRAINT ck_mov_tipo      CHECK (tipo IN ('ENTRADA', 'SALIDA')),
    CONSTRAINT ck_mov_origen    CHECK (origen IN ('COMPRA', 'VENTA', 'AJUSTE', 'DEVOLUCION_CLIENTE',
                                                  'DEVOLUCION_PROVEEDOR', 'INICIAL')),
    CONSTRAINT ck_mov_coherente CHECK (
           (tipo = 'ENTRADA' AND origen IN ('COMPRA', 'AJUSTE', 'DEVOLUCION_CLIENTE', 'INICIAL'))
        OR (tipo = 'SALIDA'  AND origen IN ('VENTA', 'AJUSTE', 'DEVOLUCION_PROVEEDOR'))),
    CONSTRAINT ck_mov_cantidad  CHECK (cantidad > 0),
    CONSTRAINT ck_mov_saldo     CHECK (saldo_cantidad >= 0),
    CONSTRAINT ck_mov_costos    CHECK (costo_unitario >= 0 AND costo_promedio >= 0),
    CONSTRAINT ck_mov_motivo    CHECK (origen <> 'AJUSTE' OR (motivo IS NOT NULL AND btrim(motivo) <> ''))  -- RN-15
);
COMMENT ON TABLE movimiento_inventario IS 'Kardex valorado: cada entrada, salida o ajuste con su saldo.';

-- =============================================================================
-- 8. CUENTAS POR COBRAR Y POR PAGAR
-- =============================================================================

-- 17. cuenta_cobrar
CREATE TABLE cuenta_cobrar (
    id_cuenta_cobrar    SERIAL          PRIMARY KEY,
    id_venta            INTEGER         NOT NULL UNIQUE REFERENCES venta (id_venta),
    id_cliente          INTEGER         NOT NULL REFERENCES cliente (id_cliente),
    monto_total         NUMERIC(14,2)   NOT NULL,
    saldo               NUMERIC(14,2)   NOT NULL,
    fecha_emision       DATE            NOT NULL,
    fecha_vencimiento   DATE            NOT NULL,
    estado              VARCHAR(15)     NOT NULL DEFAULT 'PENDIENTE',
    CONSTRAINT ck_cxc_monto     CHECK (monto_total > 0),
    CONSTRAINT ck_cxc_saldo     CHECK (saldo >= 0 AND saldo <= monto_total),
    CONSTRAINT ck_cxc_fechas    CHECK (fecha_vencimiento >= fecha_emision),
    CONSTRAINT ck_cxc_estado    CHECK (estado IN ('PENDIENTE', 'PARCIAL', 'PAGADA', 'VENCIDA'))
);
COMMENT ON TABLE cuenta_cobrar IS 'Deudas de clientes por ventas a credito.';

-- 18. pago_cliente
CREATE TABLE pago_cliente (
    id_pago_cliente     SERIAL          PRIMARY KEY,
    id_cuenta_cobrar    INTEGER         NOT NULL REFERENCES cuenta_cobrar (id_cuenta_cobrar),
    id_usuario          INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    fecha               TIMESTAMP       NOT NULL DEFAULT NOW(),
    monto               NUMERIC(14,2)   NOT NULL,
    metodo              VARCHAR(15)     NOT NULL,
    referencia          VARCHAR(50),
    CONSTRAINT ck_pc_monto  CHECK (monto > 0),
    CONSTRAINT ck_pc_metodo CHECK (metodo IN ('EFECTIVO', 'TRANSFERENCIA', 'QR'))
);
COMMENT ON TABLE pago_cliente IS 'Abonos realizados por los clientes.';

-- 19. cuenta_pagar
CREATE TABLE cuenta_pagar (
    id_cuenta_pagar     SERIAL          PRIMARY KEY,
    id_compra           INTEGER         NOT NULL UNIQUE REFERENCES compra (id_compra),
    id_proveedor        INTEGER         NOT NULL REFERENCES proveedor (id_proveedor),
    monto_total         NUMERIC(14,2)   NOT NULL,
    saldo               NUMERIC(14,2)   NOT NULL,
    fecha_vencimiento   DATE            NOT NULL,
    estado              VARCHAR(15)     NOT NULL DEFAULT 'PENDIENTE',
    CONSTRAINT ck_cxp_monto     CHECK (monto_total > 0),
    CONSTRAINT ck_cxp_saldo     CHECK (saldo >= 0 AND saldo <= monto_total),
    CONSTRAINT ck_cxp_estado    CHECK (estado IN ('PENDIENTE', 'PARCIAL', 'PAGADA', 'VENCIDA'))
);
COMMENT ON TABLE cuenta_pagar IS 'Obligaciones con proveedores por compras a credito.';

-- 20. pago_proveedor
CREATE TABLE pago_proveedor (
    id_pago_proveedor   SERIAL          PRIMARY KEY,
    id_cuenta_pagar     INTEGER         NOT NULL REFERENCES cuenta_pagar (id_cuenta_pagar),
    id_usuario          INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    fecha               TIMESTAMP       NOT NULL DEFAULT NOW(),
    monto               NUMERIC(14,2)   NOT NULL,
    metodo              VARCHAR(15)     NOT NULL,
    referencia          VARCHAR(50),
    CONSTRAINT ck_pp_monto  CHECK (monto > 0),
    CONSTRAINT ck_pp_metodo CHECK (metodo IN ('EFECTIVO', 'TRANSFERENCIA'))
);
COMMENT ON TABLE pago_proveedor IS 'Pagos realizados a proveedores.';

-- =============================================================================
-- 9. PRECIOS
-- =============================================================================

-- 21. historial_precio
CREATE TABLE historial_precio (
    id_historial    BIGSERIAL       PRIMARY KEY,
    id_producto     INTEGER         NOT NULL REFERENCES producto (id_producto),
    id_usuario      INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    id_tipo_cambio  INTEGER         REFERENCES tipo_cambio (id_tipo_cambio),
    fecha           TIMESTAMP       NOT NULL DEFAULT NOW(),
    costo_anterior  NUMERIC(12,4)   NOT NULL,
    costo_nuevo     NUMERIC(12,4)   NOT NULL,
    precio_anterior NUMERIC(12,2)   NOT NULL,
    precio_nuevo    NUMERIC(12,2)   NOT NULL,
    motivo          VARCHAR(30)     NOT NULL,
    CONSTRAINT ck_hp_motivo     CHECK (motivo IN ('COMPRA', 'TIPO_CAMBIO', 'MANUAL')),
    CONSTRAINT ck_hp_valores    CHECK (costo_anterior >= 0 AND costo_nuevo >= 0
                                       AND precio_anterior >= 0 AND precio_nuevo >= 0)
);
COMMENT ON TABLE historial_precio IS 'Trazabilidad de cambios de costo y precio de cada producto.';

-- =============================================================================
-- 10. PREDICCION
-- =============================================================================

-- 22. modelo_prediccion
CREATE TABLE modelo_prediccion (
    id_modelo           SERIAL          PRIMARY KEY,
    algoritmo           VARCHAR(50)     NOT NULL,
    version             VARCHAR(20)     NOT NULL,
    fecha_entrenamiento TIMESTAMP       NOT NULL,
    periodo_datos       VARCHAR(50)     NOT NULL,
    mae                 NUMERIC(12,4),
    rmse                NUMERIC(12,4),
    r2                  NUMERIC(6,4),
    parametros          JSONB,
    activo              BOOLEAN         NOT NULL DEFAULT FALSE,
    CONSTRAINT ux_modelo_version    UNIQUE (algoritmo, version),
    CONSTRAINT ck_modelo_metricas   CHECK ((mae IS NULL OR mae >= 0) AND (rmse IS NULL OR rmse >= 0))
);
COMMENT ON TABLE modelo_prediccion IS 'Versiones entrenadas del modelo de proyeccion y sus metricas.';
-- RN-17: solo un modelo activo.
CREATE UNIQUE INDEX ux_modelo_activo ON modelo_prediccion ((activo)) WHERE activo;

-- 23. proyeccion_venta
CREATE TABLE proyeccion_venta (
    id_proyeccion       BIGSERIAL       PRIMARY KEY,
    id_modelo           INTEGER         NOT NULL REFERENCES modelo_prediccion (id_modelo),
    id_producto         INTEGER         NOT NULL REFERENCES producto (id_producto),
    periodo_inicio      DATE            NOT NULL,
    periodo_fin         DATE            NOT NULL,
    granularidad        VARCHAR(10)     NOT NULL,
    cantidad_proyectada NUMERIC(12,2)   NOT NULL,
    limite_inferior     NUMERIC(12,2),
    limite_superior     NUMERIC(12,2),
    fecha_generacion    TIMESTAMP       NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_proy_periodo      CHECK (periodo_fin >= periodo_inicio),
    CONSTRAINT ck_proy_granularidad CHECK (granularidad IN ('SEMANAL', 'MENSUAL')),
    CONSTRAINT ck_proy_cantidad     CHECK (cantidad_proyectada >= 0),
    CONSTRAINT ck_proy_intervalo    CHECK (limite_inferior IS NULL OR limite_superior IS NULL
                                           OR limite_inferior <= limite_superior)        -- RN-18
);
COMMENT ON TABLE proyeccion_venta IS 'Resultados de proyeccion generados por el modelo.';

-- =============================================================================
-- 11. AUDITORIA
-- =============================================================================

-- 24. bitacora
CREATE TABLE bitacora (
    id_bitacora     BIGSERIAL       PRIMARY KEY,
    id_usuario      INTEGER         REFERENCES usuario (id_usuario),
    fecha_hora      TIMESTAMP       NOT NULL DEFAULT NOW(),
    accion          VARCHAR(30)     NOT NULL,
    entidad         VARCHAR(40)     NOT NULL,
    id_registro     BIGINT,
    detalle         JSONB
);
COMMENT ON TABLE bitacora IS 'Auditoria de operaciones sensibles.';

-- =============================================================================
-- 12. COTIZACION DE VIGUETAS Y PREFABRICADOS
--     Viguetas por metro lineal segun serie; plastoformo y casetones por m3.
--     El precio final al cliente = precio de lista + transporte + gastos,
--     con el incremento prorrateado entre los items segun su participacion.
-- =============================================================================

-- 25. empresa_prefabricado
CREATE TABLE empresa_prefabricado (
    id_empresa              SERIAL          PRIMARY KEY,
    nombre                  VARCHAR(40)     NOT NULL UNIQUE,
    descuento_vigueta       NUMERIC(5,4)    NOT NULL DEFAULT 0,
    precio_m3_plastoformo   NUMERIC(12,4)   NOT NULL DEFAULT 0,
    descuento_plastoformo   NUMERIC(5,4)    NOT NULL DEFAULT 0,
    activo                  BOOLEAN         NOT NULL DEFAULT TRUE,
    CONSTRAINT ck_emp_desc_vig  CHECK (descuento_vigueta BETWEEN 0 AND 1),
    CONSTRAINT ck_emp_desc_pla  CHECK (descuento_plastoformo BETWEEN 0 AND 1),
    CONSTRAINT ck_emp_m3        CHECK (precio_m3_plastoformo >= 0)
);
COMMENT ON TABLE empresa_prefabricado IS 'Fabricas de viguetas y plastoformo con su descuento y precio por m3.';

-- 26. serie_vigueta
CREATE TABLE serie_vigueta (
    id_serie        SERIAL          PRIMARY KEY,
    id_empresa      INTEGER         NOT NULL REFERENCES empresa_prefabricado (id_empresa),
    serie           VARCHAR(20)     NOT NULL,
    precio_metro    NUMERIC(12,2)   NOT NULL,
    aceros          SMALLINT,
    rango_min       NUMERIC(5,2),
    rango_max       NUMERIC(5,2),
    activo          BOOLEAN         NOT NULL DEFAULT TRUE,
    CONSTRAINT ux_serie_empresa UNIQUE (id_empresa, serie),
    CONSTRAINT ck_serie_precio  CHECK (precio_metro > 0),
    CONSTRAINT ck_serie_rango   CHECK (rango_min IS NULL OR rango_max IS NULL OR rango_min <= rango_max)
);
COMMENT ON TABLE serie_vigueta IS 'Precio de lista por metro lineal de cada serie de vigueta.';
COMMENT ON COLUMN serie_vigueta.rango_min IS 'Largo minimo recomendado por la fabrica (m); NULL = sin rango.';
COMMENT ON COLUMN serie_vigueta.rango_max IS 'Largo maximo recomendado por la fabrica (m); NULL = sin rango.';

-- 26.1 complemento_prefabricado
CREATE TABLE complemento_prefabricado (
    id_complemento  SERIAL          PRIMARY KEY,
    id_empresa      INTEGER         NOT NULL REFERENCES empresa_prefabricado (id_empresa),
    nombre          VARCHAR(30)     NOT NULL,
    precio_m3       NUMERIC(12,4)   NOT NULL,
    descuento       NUMERIC(7,6)    NOT NULL DEFAULT 0,
    activo          BOOLEAN         NOT NULL DEFAULT TRUE,
    CONSTRAINT ux_complemento_empresa UNIQUE (id_empresa, nombre),
    CONSTRAINT ck_comp_precio   CHECK (precio_m3 > 0),
    CONSTRAINT ck_comp_desc     CHECK (descuento BETWEEN 0 AND 1)
);
COMMENT ON TABLE complemento_prefabricado IS 'Tipos de complemento (plastoformo / caseton) con su precio de lista por m3 y descuento de fabrica.';

-- 27. cotizacion_vigueta
CREATE TABLE cotizacion_vigueta (
    id_cotizacion           INTEGER         PRIMARY KEY REFERENCES cotizacion (id_cotizacion) ON DELETE CASCADE,
    id_empresa_vigueta      INTEGER         REFERENCES empresa_prefabricado (id_empresa),
    id_empresa_plastoformo  INTEGER         REFERENCES empresa_prefabricado (id_empresa),
    descuento_vigueta       NUMERIC(5,4)    NOT NULL DEFAULT 0,
    descuento_plastoformo   NUMERIC(5,4)    NOT NULL DEFAULT 0,
    precio_m3               NUMERIC(12,4)   NOT NULL DEFAULT 0,
    precio_lista            NUMERIC(14,2)   NOT NULL,
    precio_fabrica          NUMERIC(14,2)   NOT NULL,
    adelanto_fabrica        NUMERIC(14,2)   NOT NULL DEFAULT 0,
    costo_transporte        NUMERIC(12,2)   NOT NULL DEFAULT 0,
    detalle_transporte      JSONB,
    cantidad_overoles       SMALLINT        NOT NULL DEFAULT 0,
    costo_overol            NUMERIC(10,2)   NOT NULL DEFAULT 55,
    costo_grua              NUMERIC(12,2)   NOT NULL DEFAULT 0,
    otros_gastos            NUMERIC(12,2)   NOT NULL DEFAULT 0,
    ganancia_estimada       NUMERIC(14,2)   NOT NULL DEFAULT 0,
    observacion             VARCHAR(300),
    CONSTRAINT ck_cv_desc       CHECK (descuento_vigueta BETWEEN 0 AND 1 AND descuento_plastoformo BETWEEN 0 AND 1),
    CONSTRAINT ck_cv_importes   CHECK (precio_lista >= 0 AND precio_fabrica >= 0 AND adelanto_fabrica >= 0
                                       AND costo_transporte >= 0 AND costo_overol >= 0 AND costo_grua >= 0
                                       AND otros_gastos >= 0 AND cantidad_overoles >= 0)
);
COMMENT ON TABLE cotizacion_vigueta IS 'Datos propios de una cotizacion de viguetas: descuentos, gastos y ganancia.';

-- 28. detalle_cotizacion_vigueta
CREATE TABLE detalle_cotizacion_vigueta (
    id_detalle              SERIAL          PRIMARY KEY,
    id_cotizacion           INTEGER         NOT NULL REFERENCES cotizacion_vigueta (id_cotizacion) ON DELETE CASCADE,
    tipo_item               VARCHAR(12)     NOT NULL,
    serie                   VARCHAR(20),
    cantidad                NUMERIC(12,2)   NOT NULL,
    medida                  NUMERIC(8,2),
    alto                    NUMERIC(8,3),
    ancho                   NUMERIC(8,3),
    largo                   NUMERIC(8,3),
    metros_lineales         NUMERIC(12,2),
    precio_unitario         NUMERIC(12,4)   NOT NULL,
    subtotal_lista          NUMERIC(14,2)   NOT NULL,
    descuento               NUMERIC(5,4)    NOT NULL DEFAULT 0,
    subtotal_fabrica        NUMERIC(14,2)   NOT NULL,
    incremento              NUMERIC(14,2)   NOT NULL DEFAULT 0,
    subtotal_final          NUMERIC(14,2)   NOT NULL,
    precio_unitario_final   NUMERIC(12,4)   NOT NULL,
    aceros                  SMALLINT,
    complemento             VARCHAR(30),
    CONSTRAINT ck_dcv_tipo      CHECK (tipo_item IN ('VIGUETA', 'PLASTOFORMO', 'CASETON')),
    CONSTRAINT ck_dcv_cantidad  CHECK (cantidad > 0),
    CONSTRAINT ck_dcv_vigueta   CHECK (tipo_item <> 'VIGUETA' OR (serie IS NOT NULL AND medida > 0)),
    CONSTRAINT ck_dcv_bloque    CHECK (tipo_item = 'VIGUETA' OR (alto > 0 AND ancho > 0 AND largo > 0))
);
COMMENT ON TABLE detalle_cotizacion_vigueta IS 'Items de la cotizacion de viguetas con el prorrateo del precio final.';
COMMENT ON COLUMN detalle_cotizacion_vigueta.aceros IS 'Aceros por vigueta de la serie al cotizar.';
COMMENT ON COLUMN detalle_cotizacion_vigueta.complemento IS 'Tipo de complemento del plastoformo o caseton (NULL = precio general de la empresa).';

-- =============================================================================
-- 13. TRANSPORTE EXTERNO Y PEDIDOS
-- =============================================================================

-- 29. tarifa_transporte
CREATE TABLE tarifa_transporte (
    id_tarifa       SERIAL          PRIMARY KEY,
    destino         VARCHAR(80)     NOT NULL UNIQUE,
    monto           NUMERIC(12,2)   NOT NULL,
    activo          BOOLEAN         NOT NULL DEFAULT TRUE,
    CONSTRAINT ck_tarifa_minima CHECK (monto >= 800)
);
COMMENT ON TABLE tarifa_transporte IS 'Tarifas fijas de transporte externo por destino (minimo Bs 800).';

-- Correlativo del numero de pedido (PED-aaaa-nnnnnn).
CREATE SEQUENCE seq_nro_pedido;

-- 30. pedido
CREATE TABLE pedido (
    id_pedido           SERIAL          PRIMARY KEY,
    nro_pedido          VARCHAR(20)     NOT NULL UNIQUE,
    id_cotizacion       INTEGER         NOT NULL UNIQUE REFERENCES cotizacion (id_cotizacion),
    id_cliente          INTEGER         NOT NULL REFERENCES cliente (id_cliente),
    id_usuario          INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    id_usuario_valida   INTEGER         REFERENCES usuario (id_usuario),
    fecha_solicitud     TIMESTAMP       NOT NULL DEFAULT NOW(),
    fecha_validacion    TIMESTAMP,
    total               NUMERIC(14,2)   NOT NULL,
    total_pagado        NUMERIC(14,2)   NOT NULL DEFAULT 0,
    saldo               NUMERIC(14,2)   NOT NULL,
    estado              VARCHAR(15)     NOT NULL DEFAULT 'SOLICITADO',
    observacion         VARCHAR(300),
    CONSTRAINT ck_pedido_importes CHECK (total > 0 AND total_pagado >= 0 AND saldo >= 0
                                         AND total_pagado + saldo = total),
    CONSTRAINT ck_pedido_estado   CHECK (estado IN ('SOLICITADO', 'VALIDADO', 'ANULADO')),
    CONSTRAINT ck_pedido_valida   CHECK (estado <> 'VALIDADO' OR id_usuario_valida IS NOT NULL)
);
COMMENT ON TABLE pedido IS 'Solicitud de pedido generada desde una cotizacion; acumula adelantos y pagos.';

-- 31. pago_pedido
CREATE TABLE pago_pedido (
    id_pago_pedido  SERIAL          PRIMARY KEY,
    id_pedido       INTEGER         NOT NULL REFERENCES pedido (id_pedido),
    id_usuario      INTEGER         NOT NULL REFERENCES usuario (id_usuario),
    fecha           TIMESTAMP       NOT NULL DEFAULT NOW(),
    tipo            VARCHAR(10)     NOT NULL,
    monto           NUMERIC(14,2)   NOT NULL,
    metodo          VARCHAR(15)     NOT NULL,
    referencia      VARCHAR(50),
    CONSTRAINT ck_pp_tipo     CHECK (tipo IN ('ADELANTO', 'PAGO')),
    CONSTRAINT ck_ppe_monto   CHECK (monto > 0),
    CONSTRAINT ck_ppe_metodo  CHECK (metodo IN ('EFECTIVO', 'TRANSFERENCIA', 'QR'))
);
COMMENT ON TABLE pago_pedido IS 'Adelantos y pagos parciales de un pedido.';

-- Despacho de pedidos validados.
ALTER TABLE despacho ADD CONSTRAINT fk_despacho_pedido FOREIGN KEY (id_pedido) REFERENCES pedido (id_pedido);

-- =============================================================================
-- INDICES DE APOYO (claves foraneas y consultas frecuentes)
-- =============================================================================
CREATE INDEX ix_usuario_rol             ON usuario (id_rol);
CREATE INDEX ix_producto_categoria      ON producto (id_categoria);
CREATE INDEX ix_producto_unidad         ON producto (id_unidad);
CREATE INDEX ix_producto_nombre         ON producto (lower(nombre));
CREATE INDEX ix_cliente_nombre          ON cliente (lower(nombre));
CREATE INDEX ix_tc_fecha                ON tipo_cambio (fecha DESC, tipo);
CREATE INDEX ix_compra_proveedor        ON compra (id_proveedor);
CREATE INDEX ix_compra_fecha            ON compra (fecha_compra);
CREATE INDEX ix_compra_estado           ON compra (estado);
CREATE INDEX ix_dc_compra               ON detalle_compra (id_compra);
CREATE INDEX ix_dc_producto             ON detalle_compra (id_producto);
CREATE INDEX ix_cot_cliente             ON cotizacion (id_cliente);
CREATE INDEX ix_cot_estado              ON cotizacion (estado, fecha_validez);
CREATE INDEX ix_dcot_cotizacion         ON detalle_cotizacion (id_cotizacion);
CREATE INDEX ix_venta_cliente           ON venta (id_cliente);
CREATE INDEX ix_venta_fecha             ON venta (fecha);
CREATE INDEX ix_venta_estado            ON venta (estado);
CREATE INDEX ix_dv_venta                ON detalle_venta (id_venta);
CREATE INDEX ix_dv_producto             ON detalle_venta (id_producto);
CREATE INDEX ix_despacho_venta          ON despacho (id_venta);
CREATE INDEX ix_despacho_pedido         ON despacho (id_pedido);
CREATE INDEX ix_despacho_estado         ON despacho (estado, fecha_programada);
CREATE INDEX ix_mov_producto_fecha      ON movimiento_inventario (id_producto, fecha, id_movimiento);
CREATE INDEX ix_mov_documento           ON movimiento_inventario (origen, id_documento);
CREATE INDEX ix_cxc_cliente_estado      ON cuenta_cobrar (id_cliente, estado);
CREATE INDEX ix_cxc_vencimiento         ON cuenta_cobrar (fecha_vencimiento) WHERE estado IN ('PENDIENTE', 'PARCIAL', 'VENCIDA');
CREATE INDEX ix_pc_cuenta               ON pago_cliente (id_cuenta_cobrar);
CREATE INDEX ix_cxp_proveedor_estado    ON cuenta_pagar (id_proveedor, estado);
CREATE INDEX ix_pp_cuenta               ON pago_proveedor (id_cuenta_pagar);
CREATE INDEX ix_hp_producto_fecha       ON historial_precio (id_producto, fecha);
CREATE INDEX ix_proy_producto_periodo   ON proyeccion_venta (id_producto, periodo_inicio);
CREATE INDEX ix_proy_modelo             ON proyeccion_venta (id_modelo);
CREATE INDEX ix_bitacora_fecha          ON bitacora (fecha_hora);
CREATE INDEX ix_bitacora_entidad        ON bitacora (entidad, id_registro);
CREATE INDEX ix_serie_empresa           ON serie_vigueta (id_empresa);
CREATE INDEX ix_complemento_empresa     ON complemento_prefabricado (id_empresa);
CREATE INDEX ix_dcv_cotizacion          ON detalle_cotizacion_vigueta (id_cotizacion);
CREATE INDEX ix_cot_tipo                ON cotizacion (tipo);
CREATE INDEX ix_pedido_estado           ON pedido (estado, fecha_solicitud);
CREATE INDEX ix_pedido_usuario          ON pedido (id_usuario);
CREATE INDEX ix_pago_pedido             ON pago_pedido (id_pedido);

-- =============================================================================
-- FUNCIONES DEL KARDEX (costo promedio ponderado movil - RN-01, RN-08)
--
--   CPP nuevo = (Saldo actual x CPP actual + Cant. entrada x Costo entrada)
--               / (Saldo actual + Cant. entrada)
--
--   Las salidas no modifican el CPP: se valoran al costo vigente.
--   Ambas funciones bloquean la fila del producto (SELECT ... FOR UPDATE) para
--   evitar inconsistencias por operaciones concurrentes, y se ejecutan dentro
--   de la transaccion del llamador (compra, venta, ajuste o devolucion), de
--   modo que un error revierte toda la operacion.
-- =============================================================================

CREATE OR REPLACE FUNCTION fn_registrar_entrada(
    p_id_producto    INTEGER,
    p_id_usuario     INTEGER,
    p_cantidad       NUMERIC,
    p_costo_unitario NUMERIC,
    p_origen         VARCHAR,
    p_id_documento   INTEGER DEFAULT NULL,
    p_motivo         VARCHAR DEFAULT NULL
)
RETURNS TABLE (
    id_movimiento   BIGINT,
    saldo_cantidad  NUMERIC,
    costo_promedio  NUMERIC,
    saldo_valorado  NUMERIC
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_stock     NUMERIC(12,2);
    v_cpp       NUMERIC(12,4);
    v_activo    BOOLEAN;
    v_nuevo_st  NUMERIC(12,2);
    v_nuevo_cpp NUMERIC(12,4);
    v_valorado  NUMERIC(14,2);
    v_id        BIGINT;
BEGIN
    IF p_cantidad IS NULL OR p_cantidad <= 0 THEN
        RAISE EXCEPTION 'La cantidad de la entrada debe ser mayor que cero (recibido: %)', p_cantidad
            USING ERRCODE = '22023';
    END IF;
    IF p_costo_unitario IS NULL OR p_costo_unitario < 0 THEN
        RAISE EXCEPTION 'El costo unitario de la entrada no puede ser negativo (recibido: %)', p_costo_unitario
            USING ERRCODE = '22023';
    END IF;
    IF p_origen NOT IN ('COMPRA', 'AJUSTE', 'DEVOLUCION_CLIENTE', 'INICIAL') THEN
        RAISE EXCEPTION 'Origen de entrada no valido: %', p_origen USING ERRCODE = '22023';
    END IF;

    -- 1. Bloquear el producto y leer saldo y costo promedio actuales.
    SELECT p.stock_actual, p.costo_promedio, p.activo
      INTO v_stock, v_cpp, v_activo
      FROM triguero.producto p
     WHERE p.id_producto = p_id_producto
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El producto % no existe', p_id_producto USING ERRCODE = 'P0002';
    END IF;
    IF NOT v_activo THEN
        RAISE EXCEPTION 'El producto % esta inactivo', p_id_producto USING ERRCODE = '55000';
    END IF;

    -- 2. Nuevo costo promedio ponderado y nuevo saldo.
    v_nuevo_st  := v_stock + p_cantidad;
    v_nuevo_cpp := round((v_stock * v_cpp + p_cantidad * p_costo_unitario) / v_nuevo_st, 4);
    v_valorado  := round(v_nuevo_st * v_nuevo_cpp, 2);

    -- 4. Actualizar el producto.
    UPDATE triguero.producto
       SET stock_actual = v_nuevo_st,
           costo_promedio = v_nuevo_cpp
     WHERE producto.id_producto = p_id_producto;

    -- 5. Registrar el movimiento en el Kardex.
    INSERT INTO triguero.movimiento_inventario
           (id_producto, id_usuario, tipo, origen, id_documento, cantidad,
            costo_unitario, saldo_cantidad, costo_promedio, saldo_valorado, motivo)
    VALUES (p_id_producto, p_id_usuario, 'ENTRADA', p_origen, p_id_documento, p_cantidad,
            p_costo_unitario, v_nuevo_st, v_nuevo_cpp, v_valorado, p_motivo)
    RETURNING movimiento_inventario.id_movimiento INTO v_id;

    RETURN QUERY SELECT v_id, v_nuevo_st::NUMERIC, v_nuevo_cpp::NUMERIC, v_valorado::NUMERIC;
END;
$$;

COMMENT ON FUNCTION fn_registrar_entrada(INTEGER, INTEGER, NUMERIC, NUMERIC, VARCHAR, INTEGER, VARCHAR)
    IS 'Registra una entrada al Kardex y recalcula el costo promedio ponderado (RN-01).';


CREATE OR REPLACE FUNCTION fn_registrar_salida(
    p_id_producto  INTEGER,
    p_id_usuario   INTEGER,
    p_cantidad     NUMERIC,
    p_origen       VARCHAR,
    p_id_documento INTEGER DEFAULT NULL,
    p_motivo       VARCHAR DEFAULT NULL
)
RETURNS TABLE (
    id_movimiento   BIGINT,
    costo_unitario  NUMERIC,
    saldo_cantidad  NUMERIC,
    costo_promedio  NUMERIC,
    saldo_valorado  NUMERIC
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_stock     NUMERIC(12,2);
    v_cpp       NUMERIC(12,4);
    v_nombre    VARCHAR(100);
    v_nuevo_st  NUMERIC(12,2);
    v_valorado  NUMERIC(14,2);
    v_id        BIGINT;
BEGIN
    IF p_cantidad IS NULL OR p_cantidad <= 0 THEN
        RAISE EXCEPTION 'La cantidad de la salida debe ser mayor que cero (recibido: %)', p_cantidad
            USING ERRCODE = '22023';
    END IF;
    IF p_origen NOT IN ('VENTA', 'AJUSTE', 'DEVOLUCION_PROVEEDOR') THEN
        RAISE EXCEPTION 'Origen de salida no valido: %', p_origen USING ERRCODE = '22023';
    END IF;

    -- 1. Bloquear el producto y leer saldo y costo promedio actuales.
    SELECT p.stock_actual, p.costo_promedio, p.nombre
      INTO v_stock, v_cpp, v_nombre
      FROM triguero.producto p
     WHERE p.id_producto = p_id_producto
       FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'El producto % no existe', p_id_producto USING ERRCODE = 'P0002';
    END IF;

    -- 3. RN-08: no se permite una salida mayor al stock disponible.
    IF p_cantidad > v_stock THEN
        RAISE EXCEPTION 'Stock insuficiente para "%": disponible %, solicitado %',
                        v_nombre, v_stock, p_cantidad
            USING ERRCODE = 'P0001';
    END IF;

    v_nuevo_st := v_stock - p_cantidad;
    v_valorado := round(v_nuevo_st * v_cpp, 2);

    -- 4. Actualizar el producto (el costo promedio no cambia).
    UPDATE triguero.producto
       SET stock_actual = v_nuevo_st
     WHERE producto.id_producto = p_id_producto;

    -- 5. Registrar el movimiento valorado al costo promedio vigente.
    INSERT INTO triguero.movimiento_inventario
           (id_producto, id_usuario, tipo, origen, id_documento, cantidad,
            costo_unitario, saldo_cantidad, costo_promedio, saldo_valorado, motivo)
    VALUES (p_id_producto, p_id_usuario, 'SALIDA', p_origen, p_id_documento, p_cantidad,
            v_cpp, v_nuevo_st, v_cpp, v_valorado, p_motivo)
    RETURNING movimiento_inventario.id_movimiento INTO v_id;

    RETURN QUERY SELECT v_id, v_cpp::NUMERIC, v_nuevo_st::NUMERIC, v_cpp::NUMERIC, v_valorado::NUMERIC;
END;
$$;

COMMENT ON FUNCTION fn_registrar_salida(INTEGER, INTEGER, NUMERIC, VARCHAR, INTEGER, VARCHAR)
    IS 'Registra una salida del Kardex valorada al costo promedio vigente; rechaza salidas mayores al stock (RN-08).';

-- =============================================================================
-- VISTA v_ventas_semanales
--   Cantidad vendida por producto y por semana (lunes a domingo), excluyendo
--   ventas anuladas. Las semanas sin ventas, entre la primera venta del
--   producto y la semana actual, se completan con cero (seccion 3.8.4).
--   Es la fuente de datos del servicio de prediccion.
-- =============================================================================
CREATE OR REPLACE VIEW v_ventas_semanales AS
WITH ventas AS (
    SELECT dv.id_producto,
           date_trunc('week', v.fecha)::date   AS semana_inicio,
           SUM(dv.cantidad)                    AS cantidad_vendida,
           SUM(dv.subtotal)                    AS importe_vendido,
           COUNT(DISTINCT v.id_venta)          AS nro_ventas
      FROM triguero.venta v
      JOIN triguero.detalle_venta dv ON dv.id_venta = v.id_venta
     WHERE v.estado <> 'ANULADA'
     GROUP BY dv.id_producto, date_trunc('week', v.fecha)::date
),
rango AS (
    SELECT id_producto, MIN(semana_inicio) AS primera_semana
      FROM ventas
     GROUP BY id_producto
),
calendario AS (
    SELECT r.id_producto, gs::date AS semana_inicio
      FROM rango r
     CROSS JOIN LATERAL generate_series(r.primera_semana,
                                        date_trunc('week', CURRENT_DATE)::date,
                                        INTERVAL '1 week') AS gs
)
SELECT c.id_producto,
       p.codigo,
       p.nombre                                        AS producto,
       p.id_categoria,
       c.semana_inicio,
       (c.semana_inicio + 6)                           AS semana_fin,
       EXTRACT(ISOYEAR FROM c.semana_inicio)::int      AS anio,
       EXTRACT(WEEK FROM c.semana_inicio)::int         AS nro_semana,
       EXTRACT(MONTH FROM c.semana_inicio)::int        AS mes,
       COALESCE(v.cantidad_vendida, 0)::NUMERIC(14,2)  AS cantidad_vendida,
       COALESCE(v.importe_vendido, 0)::NUMERIC(14,2)   AS importe_vendido,
       COALESCE(v.nro_ventas, 0)::int                  AS nro_ventas
  FROM calendario c
  JOIN triguero.producto p ON p.id_producto = c.id_producto
  LEFT JOIN ventas v ON v.id_producto = c.id_producto
                    AND v.semana_inicio = c.semana_inicio;

COMMENT ON VIEW v_ventas_semanales IS
    'Ventas semanales por producto (sin anuladas, semanas vacias = 0). Fuente del modelo de proyeccion.';

-- Fin del script
