package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.dto.CotizacionDtos.Pagina;
import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/**
 * Catalogo de productos y consulta del Kardex.
 * El stock y el costo promedio NO se editan: solo cambian con movimientos de
 * inventario (fn_registrar_entrada / fn_registrar_salida). Al crear un producto
 * puede registrarse un inventario inicial, que entra por el Kardex.
 */
@Service
public class ProductoService {

    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;

    public ProductoService(JdbcTemplate jdbc, BitacoraService bitacora) {
        this.jdbc = jdbc;
        this.bitacora = bitacora;
    }

    public record Opcion(Integer id, String nombre, String abreviatura) {
    }

    public record ProductoFicha(Integer id, String codigo, String nombre, String marca, Integer idCategoria,
                                String categoria, Integer idUnidad, String unidad, String monedaReferencia,
                                boolean afectadoTc, BigDecimal stockActual, BigDecimal stockMinimo,
                                BigDecimal costoPromedio, BigDecimal costoReposicion, BigDecimal margenUtilidad,
                                BigDecimal precioVenta, BigDecimal rendimiento, String tipoMedida, boolean activo) {
    }

    public record ProductoForm(String codigo, String nombre, String marca, Integer idCategoria, Integer idUnidad,
                               String monedaReferencia, Boolean afectadoTc, BigDecimal stockMinimo,
                               BigDecimal margenUtilidad, BigDecimal precioVenta, BigDecimal rendimiento,
                               String tipoMedida, Boolean activo, BigDecimal stockInicial, BigDecimal costoInicial) {
    }

    @Transactional(readOnly = true)
    public List<Opcion> categorias() {
        return jdbc.query("SELECT id_categoria, nombre, NULL FROM triguero.categoria ORDER BY nombre",
            (rs, i) -> new Opcion(rs.getInt(1), rs.getString(2), null));
    }

    @Transactional(readOnly = true)
    public List<Opcion> unidades() {
        return jdbc.query("SELECT id_unidad, nombre, abreviatura FROM triguero.unidad_medida ORDER BY nombre",
            (rs, i) -> new Opcion(rs.getInt(1), rs.getString(2), rs.getString(3)));
    }

    private static final String SELECT = """
        SELECT p.id_producto, p.codigo, p.nombre, p.marca, p.id_categoria, c.nombre, p.id_unidad, u.abreviatura,
               p.moneda_referencia, p.afectado_tc, p.stock_actual, p.stock_minimo, p.costo_promedio,
               p.costo_reposicion, p.margen_utilidad, p.precio_venta, p.rendimiento, p.tipo_medida, p.activo
          FROM triguero.producto p
          JOIN triguero.categoria c ON c.id_categoria = p.id_categoria
          JOIN triguero.unidad_medida u ON u.id_unidad = p.id_unidad
        """;

    private static ProductoFicha ficha(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new ProductoFicha(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getInt(5),
            rs.getString(6), rs.getInt(7), rs.getString(8), rs.getString(9).trim(), rs.getBoolean(10),
            rs.getBigDecimal(11), rs.getBigDecimal(12), rs.getBigDecimal(13), rs.getBigDecimal(14), rs.getBigDecimal(15),
            rs.getBigDecimal(16), rs.getBigDecimal(17), rs.getString(18), rs.getBoolean(19));
    }

    @Transactional(readOnly = true)
    public Pagina<ProductoFicha> listar(String q, Integer idCategoria, boolean inactivos, boolean soloStockMinimo,
                                        int pagina, int tamanio) {
        int tam = Math.min(Math.max(tamanio, 1), 100);
        int pag = Math.max(pagina, 0);
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> args = new ArrayList<>();
        if (!inactivos) {
            where.append(" AND p.activo");
        }
        if (idCategoria != null) {
            where.append(" AND p.id_categoria = ?");
            args.add(idCategoria);
        }
        if (soloStockMinimo) {
            where.append(" AND p.stock_minimo > 0 AND p.stock_actual <= p.stock_minimo");
        }
        if (q != null && !q.isBlank()) {
            for (String w : q.trim().toLowerCase(Locale.ROOT).split("\\s+")) {
                where.append(" AND lower(p.nombre || ' ' || p.codigo || ' ' || COALESCE(p.marca, '')) LIKE ?");
                args.add("%" + w.replace("%", "") + "%");
            }
        }
        String desde = SELECT.substring(SELECT.indexOf("  FROM"));
        Long total = jdbc.queryForObject("SELECT COUNT(*) " + desde + where, Long.class, args.toArray());
        List<Object> a = new ArrayList<>(args);
        a.add(tam);
        a.add((long) pag * tam);
        return new Pagina<>(jdbc.query(SELECT + where + " ORDER BY p.activo DESC, c.nombre, p.nombre LIMIT ? OFFSET ?",
            (rs, i) -> ficha(rs), a.toArray()), total == null ? 0 : total, pag, tam);
    }

    @Transactional(readOnly = true)
    public ProductoFicha obtener(Integer id) {
        List<ProductoFicha> r = jdbc.query(SELECT + " WHERE p.id_producto = ?", (rs, i) -> ficha(rs), id);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Producto");
        }
        return r.get(0);
    }

    private static void validar(ProductoForm f) {
        if (f.codigo() == null || !f.codigo().trim().matches("[A-Za-z0-9._-]{2,20}")) {
            throw NegocioException.invalido("Codigo: 2 a 20 caracteres (letras, numeros, punto, guion)");
        }
        if (f.nombre() == null || f.nombre().isBlank()) {
            throw NegocioException.invalido("Ingrese el nombre del producto");
        }
        if (f.idCategoria() == null || f.idUnidad() == null) {
            throw NegocioException.invalido("Seleccione la categoria y la unidad de venta");
        }
        if (!Set.of("BOB", "USD").contains(f.monedaReferencia() == null ? "BOB" : f.monedaReferencia())) {
            throw NegocioException.invalido("Moneda no valida");
        }
        if (neg(f.stockMinimo()) || neg(f.margenUtilidad()) || neg(f.precioVenta())) {
            throw NegocioException.invalido("Stock minimo, margen y precio no pueden ser negativos");
        }
        if (f.margenUtilidad() != null && f.margenUtilidad().compareTo(new BigDecimal("500")) > 0) {
            throw NegocioException.invalido("El margen no puede superar 500 %");
        }
        boolean conRendimiento = f.rendimiento() != null && f.rendimiento().signum() > 0;
        String tm = f.tipoMedida() == null || f.tipoMedida().isBlank() ? null : f.tipoMedida();
        if (tm != null && !Set.of("M2", "ML", "UNIDAD").contains(tm)) {
            throw NegocioException.invalido("Tipo de medida no valido");
        }
        if (conRendimiento != (tm != null && !"UNIDAD".equals(tm))) {
            throw NegocioException.invalido("Si cotiza por m2 o ml, indique el rendimiento (unidades por m2 o ml)");
        }
    }

    /** Regla de coherencia: un precio de venta definido no puede quedar por debajo del costo (venta a perdida). */
    private static void noBajoCosto(BigDecimal precio, BigDecimal costo) {
        if (precio.signum() > 0 && costo != null && precio.compareTo(costo) < 0) {
            throw NegocioException.invalido("El precio de venta (" + precio.toPlainString()
                + ") no puede ser menor al costo promedio (" + costo.setScale(2, java.math.RoundingMode.HALF_UP).toPlainString() + ")");
        }
    }

    private static boolean neg(BigDecimal v) {
        return v != null && v.signum() < 0;
    }

    private static BigDecimal cero(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }

    @Transactional
    public ProductoFicha crear(ProductoForm f, UsuarioAutenticado autor) {
        validar(f);
        String codigo = f.codigo().trim().toUpperCase(Locale.ROOT);
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM triguero.producto WHERE upper(codigo) = ?",
            Integer.class, codigo);
        if (dup != null && dup > 0) {
            throw NegocioException.conflicto("Ya existe un producto con el codigo " + codigo);
        }
        boolean porMedida = f.rendimiento() != null && f.rendimiento().signum() > 0;
        Integer id = jdbc.queryForObject("""
            INSERT INTO triguero.producto (id_categoria, id_unidad, codigo, nombre, marca, moneda_referencia, afectado_tc,
                                           stock_minimo, margen_utilidad, precio_venta, rendimiento, tipo_medida)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id_producto
            """, Integer.class, f.idCategoria(), f.idUnidad(), codigo, f.nombre().trim(), TercerosService.vacio(f.marca()),
            f.monedaReferencia() == null ? "BOB" : f.monedaReferencia(), Boolean.TRUE.equals(f.afectadoTc()),
            cero(f.stockMinimo()), cero(f.margenUtilidad()), cero(f.precioVenta()),
            porMedida ? f.rendimiento() : null, porMedida ? f.tipoMedida() : null);
        // Inventario inicial por el Kardex (costo promedio inicial).
        if (f.stockInicial() != null && f.stockInicial().signum() > 0) {
            if (f.costoInicial() == null || f.costoInicial().signum() < 0) {
                throw NegocioException.invalido("Indique el costo unitario del inventario inicial");
            }
            noBajoCosto(cero(f.precioVenta()), f.costoInicial());
            jdbc.queryForObject("SELECT id_movimiento FROM triguero.fn_registrar_entrada(?, ?, ?, ?, 'INICIAL', NULL, ?)",
                Long.class, id, autor.id(), f.stockInicial(), f.costoInicial(), "Inventario inicial");
        }
        bitacora.registrar(autor.id(), "CREAR", "producto", id.longValue(), Map.of("codigo", codigo,
            "precio", cero(f.precioVenta())));
        return obtener(id);
    }

    @Transactional
    public ProductoFicha actualizar(Integer id, ProductoForm f, UsuarioAutenticado autor) {
        validar(f);
        ProductoFicha a = obtener(id);
        String codigo = f.codigo().trim().toUpperCase(Locale.ROOT);
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM triguero.producto WHERE upper(codigo) = ? AND id_producto <> ?",
            Integer.class, codigo, id);
        if (dup != null && dup > 0) {
            throw NegocioException.conflicto("Ya existe un producto con el codigo " + codigo);
        }
        boolean porMedida = f.rendimiento() != null && f.rendimiento().signum() > 0;
        BigDecimal precio = cero(f.precioVenta());
        noBajoCosto(precio, a.costoPromedio());
        jdbc.update("""
            UPDATE triguero.producto
               SET id_categoria = ?, id_unidad = ?, codigo = ?, nombre = ?, marca = ?, moneda_referencia = ?,
                   afectado_tc = ?, stock_minimo = ?, margen_utilidad = ?, precio_venta = ?, rendimiento = ?,
                   tipo_medida = ?, activo = ?
             WHERE id_producto = ?
            """, f.idCategoria(), f.idUnidad(), codigo, f.nombre().trim(), TercerosService.vacio(f.marca()),
            f.monedaReferencia() == null ? "BOB" : f.monedaReferencia(), Boolean.TRUE.equals(f.afectadoTc()),
            cero(f.stockMinimo()), cero(f.margenUtilidad()), precio, porMedida ? f.rendimiento() : null,
            porMedida ? f.tipoMedida() : null, f.activo() == null || f.activo(), id);
        if (precio.compareTo(a.precioVenta()) != 0) {
            jdbc.update("""
                INSERT INTO triguero.historial_precio
                    (id_producto, id_usuario, costo_anterior, costo_nuevo, precio_anterior, precio_nuevo, motivo)
                VALUES (?, ?, ?, ?, ?, ?, 'MANUAL')
                """, id, autor.id(), a.costoPromedio(), a.costoPromedio(), a.precioVenta(), precio);
        }
        Map<String, Object> det = new LinkedHashMap<>();
        det.put("codigo", codigo);
        det.put("precioAnterior", a.precioVenta());
        det.put("precioNuevo", precio);
        det.put("activo", f.activo() == null || f.activo());
        bitacora.registrar(autor.id(), "MODIFICAR", "producto", id.longValue(), det);
        return obtener(id);
    }

    /* =============================== Kardex =============================== */

    public record Movimiento(Long id, LocalDateTime fecha, String tipo, String origen, Integer idDocumento,
                             String documento, BigDecimal cantidad, BigDecimal costoUnitario, BigDecimal saldoCantidad,
                             BigDecimal costoPromedio, BigDecimal saldoValorado, String motivo, String usuario) {
    }

    public record Kardex(ProductoFicha producto, LocalDate desde, LocalDate hasta, BigDecimal saldoInicial,
                         BigDecimal valorInicial, BigDecimal entradas, BigDecimal salidas, BigDecimal saldoFinal,
                         BigDecimal valorFinal, List<Movimiento> movimientos) {
    }

    @Transactional(readOnly = true)
    public Kardex kardex(Integer id, LocalDate desde, LocalDate hasta) {
        if (desde.isAfter(hasta)) {
            throw NegocioException.invalido("La fecha inicial no puede ser posterior a la final");
        }
        ProductoFicha p = obtener(id);
        BigDecimal[] inicial = jdbc.query("""
            SELECT saldo_cantidad, saldo_valorado FROM triguero.movimiento_inventario
             WHERE id_producto = ? AND fecha < ? ORDER BY fecha DESC, id_movimiento DESC LIMIT 1
            """, rs -> rs.next() ? new BigDecimal[] {rs.getBigDecimal(1), rs.getBigDecimal(2)}
                : new BigDecimal[] {BigDecimal.ZERO, BigDecimal.ZERO}, id, desde.atStartOfDay());
        List<Movimiento> movs = jdbc.query("""
            SELECT m.id_movimiento, m.fecha, m.tipo, m.origen, m.id_documento,
                   CASE m.origen
                     WHEN 'COMPRA' THEN (SELECT 'Compra ' || COALESCE(c.nro_documento, '#' || c.id_compra)
                                           FROM triguero.compra c WHERE c.id_compra = m.id_documento)
                     WHEN 'VENTA' THEN (SELECT v.nro_venta FROM triguero.venta v WHERE v.id_venta = m.id_documento)
                     ELSE NULL END,
                   m.cantidad, m.costo_unitario, m.saldo_cantidad, m.costo_promedio, m.saldo_valorado, m.motivo,
                   u.nombre_completo
              FROM triguero.movimiento_inventario m JOIN triguero.usuario u ON u.id_usuario = m.id_usuario
             WHERE m.id_producto = ? AND m.fecha >= ? AND m.fecha < ?
             ORDER BY m.fecha, m.id_movimiento
            """, (rs, i) -> new Movimiento(rs.getLong(1), rs.getObject(2, LocalDateTime.class), rs.getString(3),
            rs.getString(4), (Integer) rs.getObject(5), rs.getString(6), rs.getBigDecimal(7), rs.getBigDecimal(8),
            rs.getBigDecimal(9), rs.getBigDecimal(10), rs.getBigDecimal(11), rs.getString(12), rs.getString(13)),
            id, desde.atStartOfDay(), hasta.plusDays(1).atStartOfDay());
        BigDecimal entradas = movs.stream().filter(m -> "ENTRADA".equals(m.tipo())).map(Movimiento::cantidad)
            .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal salidas = movs.stream().filter(m -> "SALIDA".equals(m.tipo())).map(Movimiento::cantidad)
            .reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal saldoFinal = movs.isEmpty() ? inicial[0] : movs.get(movs.size() - 1).saldoCantidad();
        BigDecimal valorFinal = movs.isEmpty() ? inicial[1] : movs.get(movs.size() - 1).saldoValorado();
        return new Kardex(p, desde, hasta, inicial[0], inicial[1], entradas, salidas, saldoFinal, valorFinal, movs);
    }
}
