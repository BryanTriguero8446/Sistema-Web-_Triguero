package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.Roles;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/**
 * Reportes gerenciales de un periodo: ventas por dia, productos y categorias,
 * canales y formas de pago, compras por proveedor, inventario valorado y cartera.
 * La utilidad, los costos y las compras solo se entregan al administrador.
 */
@Service
public class ReporteService {

    private static final String VALIDAS = " v.estado <> 'ANULADA' AND v.fecha >= ? AND v.fecha < ?";

    private final JdbcTemplate jdbc;

    public ReporteService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Totales(int ventas, BigDecimal total, BigDecimal utilidad, BigDecimal ticketPromedio,
                          BigDecimal descuentos, int anuladas, BigDecimal totalAnterior, BigDecimal compras) {
    }

    public record PuntoDia(LocalDate fecha, int ventas, BigDecimal total, BigDecimal utilidad) {
    }

    public record FilaProducto(String codigo, String producto, String unidad, BigDecimal cantidad, BigDecimal importe,
                               BigDecimal utilidad) {
    }

    public record FilaGrupo(String nombre, int cantidad, BigDecimal importe, BigDecimal utilidad) {
    }

    public record FilaInventario(String categoria, int productos, BigDecimal unidades, BigDecimal valor,
                                 int bajoMinimo) {
    }

    public record ProductoCritico(String codigo, String producto, String unidad, BigDecimal stock,
                                  BigDecimal minimo) {
    }

    public record Cartera(BigDecimal porCobrar, BigDecimal cobrarVencido, BigDecimal porPagar,
                          BigDecimal pagarVencido) {
    }

    public record Reporte(LocalDate desde, LocalDate hasta, boolean conUtilidad, Totales totales,
                          List<PuntoDia> porDia, List<FilaProducto> productos, List<FilaGrupo> categorias,
                          List<FilaGrupo> canales, List<FilaGrupo> pagos, List<FilaGrupo> vendedores,
                          List<FilaGrupo> clientes, List<FilaGrupo> proveedores, List<FilaInventario> inventario,
                          List<ProductoCritico> criticos, Cartera cartera) {
    }

    @Transactional(readOnly = true)
    public Reporte generar(LocalDate desde, LocalDate hasta, UsuarioAutenticado u) {
        LocalDate h = hasta == null ? CotizacionService.hoy() : hasta;
        LocalDate d = desde == null ? h.withDayOfMonth(1) : desde;
        if (h.isBefore(d)) {
            throw NegocioException.invalido("La fecha final no puede ser anterior a la inicial");
        }
        long dias = ChronoUnit.DAYS.between(d, h) + 1;
        if (dias > 366) {
            throw NegocioException.invalido("El periodo no puede superar un año");
        }
        boolean admin = Roles.esAdmin(u);
        LocalDateTime ini = d.atStartOfDay();
        LocalDateTime fin = h.plusDays(1).atStartOfDay();

        Totales t = jdbc.queryForObject("""
            SELECT COUNT(*) FILTER (WHERE v.estado <> 'ANULADA')::int,
                   COALESCE(SUM(v.total) FILTER (WHERE v.estado <> 'ANULADA'), 0),
                   COALESCE(SUM(v.utilidad) FILTER (WHERE v.estado <> 'ANULADA'), 0),
                   COALESCE(AVG(v.total) FILTER (WHERE v.estado <> 'ANULADA'), 0)::numeric(14,2),
                   COALESCE(SUM(v.descuento) FILTER (WHERE v.estado <> 'ANULADA'), 0),
                   COUNT(*) FILTER (WHERE v.estado = 'ANULADA')::int,
                   (SELECT COALESCE(SUM(total), 0) FROM triguero.venta
                     WHERE estado <> 'ANULADA' AND fecha >= ? AND fecha < ?),
                   (SELECT COALESCE(SUM(total_bs), 0) FROM triguero.compra
                     WHERE estado <> 'ANULADA' AND fecha_compra BETWEEN ? AND ?)
              FROM triguero.venta v WHERE v.fecha >= ? AND v.fecha < ?
            """, (rs, i) -> new Totales(rs.getInt(1), rs.getBigDecimal(2), admin ? rs.getBigDecimal(3) : null,
            rs.getBigDecimal(4), rs.getBigDecimal(5), rs.getInt(6), rs.getBigDecimal(7),
            admin ? rs.getBigDecimal(8) : null),
            ini.minusDays(dias), ini, d, h, ini, fin);

        List<PuntoDia> porDia = jdbc.query("""
            SELECT g::date, COUNT(v.id_venta)::int, COALESCE(SUM(v.total), 0), COALESCE(SUM(v.utilidad), 0)
              FROM generate_series(?::date, ?::date, interval '1 day') g
              LEFT JOIN triguero.venta v ON v.fecha::date = g::date AND v.estado <> 'ANULADA'
             GROUP BY 1 ORDER BY 1
            """, (rs, i) -> new PuntoDia(rs.getObject(1, LocalDate.class), rs.getInt(2), rs.getBigDecimal(3),
            admin ? rs.getBigDecimal(4) : null), d, h);

        List<FilaProducto> productos = jdbc.query("""
            SELECT p.codigo, p.nombre, um.abreviatura, SUM(dv.cantidad), SUM(dv.subtotal),
                   SUM(dv.subtotal - dv.costo_unitario * dv.cantidad)::numeric(14,2)
              FROM triguero.detalle_venta dv
              JOIN triguero.venta v ON v.id_venta = dv.id_venta
              JOIN triguero.producto p ON p.id_producto = dv.id_producto
              JOIN triguero.unidad_medida um ON um.id_unidad = p.id_unidad
             WHERE""" + VALIDAS + """
             GROUP BY p.codigo, p.nombre, um.abreviatura ORDER BY 5 DESC LIMIT 15
            """, (rs, i) -> new FilaProducto(rs.getString(1), rs.getString(2), rs.getString(3), rs.getBigDecimal(4),
            rs.getBigDecimal(5), admin ? rs.getBigDecimal(6) : null), ini, fin);

        List<FilaGrupo> categorias = jdbc.query("""
            SELECT c.nombre, COUNT(DISTINCT v.id_venta)::int, SUM(dv.subtotal),
                   SUM(dv.subtotal - dv.costo_unitario * dv.cantidad)::numeric(14,2)
              FROM triguero.detalle_venta dv
              JOIN triguero.venta v ON v.id_venta = dv.id_venta
              JOIN triguero.producto p ON p.id_producto = dv.id_producto
              JOIN triguero.categoria c ON c.id_categoria = p.id_categoria
             WHERE""" + VALIDAS + """
             GROUP BY c.nombre ORDER BY 3 DESC
            """, (rs, i) -> grupo(rs, admin), ini, fin);

        List<FilaGrupo> canales = agrupar("v.canal", ini, fin, admin);
        List<FilaGrupo> pagos = agrupar("v.tipo_pago", ini, fin, admin);
        List<FilaGrupo> vendedores = jdbc.query("""
            SELECT u.nombre_completo, COUNT(*)::int, SUM(v.total), SUM(v.utilidad)
              FROM triguero.venta v JOIN triguero.usuario u ON u.id_usuario = v.id_usuario
             WHERE""" + VALIDAS + " GROUP BY 1 ORDER BY 3 DESC", (rs, i) -> grupo(rs, admin), ini, fin);
        List<FilaGrupo> clientes = jdbc.query("""
            SELECT COALESCE(c.nombre, 'Clientes eventuales sin registro'), COUNT(*)::int, SUM(v.total),
                   SUM(v.utilidad)
              FROM triguero.venta v LEFT JOIN triguero.cliente c ON c.id_cliente = v.id_cliente
             WHERE""" + VALIDAS + " GROUP BY 1 ORDER BY 3 DESC LIMIT 10", (rs, i) -> grupo(rs, admin), ini, fin);

        List<FilaGrupo> proveedores = admin ? jdbc.query("""
            SELECT pr.razon_social, COUNT(*)::int, SUM(c.total_bs), NULL::numeric
              FROM triguero.compra c JOIN triguero.proveedor pr ON pr.id_proveedor = c.id_proveedor
             WHERE c.estado <> 'ANULADA' AND c.fecha_compra BETWEEN ? AND ?
             GROUP BY 1 ORDER BY 3 DESC
            """, (rs, i) -> grupo(rs, false), d, h) : List.of();

        List<FilaInventario> inventario = jdbc.query("""
            SELECT c.nombre, COUNT(*)::int, SUM(p.stock_actual), SUM(p.stock_actual * p.costo_promedio)::numeric(14,2),
                   COUNT(*) FILTER (WHERE p.stock_actual <= p.stock_minimo)::int
              FROM triguero.producto p JOIN triguero.categoria c ON c.id_categoria = p.id_categoria
             WHERE p.activo GROUP BY c.nombre ORDER BY 4 DESC
            """, (rs, i) -> new FilaInventario(rs.getString(1), rs.getInt(2), rs.getBigDecimal(3),
            rs.getBigDecimal(4), rs.getInt(5)));

        List<ProductoCritico> criticos = jdbc.query("""
            SELECT p.codigo, p.nombre, um.abreviatura, p.stock_actual, p.stock_minimo
              FROM triguero.producto p JOIN triguero.unidad_medida um ON um.id_unidad = p.id_unidad
             WHERE p.activo AND p.stock_actual <= p.stock_minimo
             ORDER BY p.stock_actual / NULLIF(p.stock_minimo, 0) NULLS FIRST, p.nombre LIMIT 20
            """, (rs, i) -> new ProductoCritico(rs.getString(1), rs.getString(2), rs.getString(3),
            rs.getBigDecimal(4), rs.getBigDecimal(5)));

        LocalDate hoy = CotizacionService.hoy();
        Cartera cartera = jdbc.queryForObject("""
            SELECT (SELECT COALESCE(SUM(saldo), 0) FROM triguero.cuenta_cobrar WHERE saldo > 0),
                   (SELECT COALESCE(SUM(saldo), 0) FROM triguero.cuenta_cobrar WHERE saldo > 0 AND fecha_vencimiento < ?),
                   (SELECT COALESCE(SUM(saldo), 0) FROM triguero.cuenta_pagar WHERE saldo > 0),
                   (SELECT COALESCE(SUM(saldo), 0) FROM triguero.cuenta_pagar WHERE saldo > 0 AND fecha_vencimiento < ?)
            """, (rs, i) -> new Cartera(rs.getBigDecimal(1), rs.getBigDecimal(2), admin ? rs.getBigDecimal(3) : null,
            admin ? rs.getBigDecimal(4) : null), hoy, hoy);

        return new Reporte(d, h, admin, t, porDia, productos, categorias, canales, pagos, vendedores, clientes,
            proveedores, inventario, criticos, cartera);
    }

    private List<FilaGrupo> agrupar(String columna, LocalDateTime ini, LocalDateTime fin, boolean admin) {
        // columna es una constante interna (v.canal / v.tipo_pago), no un dato del usuario.
        return jdbc.query("SELECT " + columna + ", COUNT(*)::int, SUM(v.total), SUM(v.utilidad)"
            + " FROM triguero.venta v WHERE" + VALIDAS + " GROUP BY 1 ORDER BY 3 DESC",
            (rs, i) -> grupo(rs, admin), ini, fin);
    }

    private static FilaGrupo grupo(java.sql.ResultSet rs, boolean admin) throws java.sql.SQLException {
        return new FilaGrupo(rs.getString(1), rs.getInt(2), rs.getBigDecimal(3), admin ? rs.getBigDecimal(4) : null);
    }
}
