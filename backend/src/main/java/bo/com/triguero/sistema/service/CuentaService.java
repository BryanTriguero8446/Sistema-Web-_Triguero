package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/**
 * Cuentas por cobrar (ventas a credito) y por pagar (compras a credito).
 * Estados: PENDIENTE -> PARCIAL -> PAGADA; VENCIDA si pasa la fecha con saldo.
 * Cada abono se registra con la cuenta bloqueada (FOR UPDATE) y no puede superar el saldo.
 */
@Service
public class CuentaService {

    private static final Set<String> METODOS_COBRO = Set.of("EFECTIVO", "TRANSFERENCIA", "QR");
    private static final Set<String> METODOS_PAGO = Set.of("EFECTIVO", "TRANSFERENCIA");

    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;

    public CuentaService(JdbcTemplate jdbc, BitacoraService bitacora) {
        this.jdbc = jdbc;
        this.bitacora = bitacora;
    }

    /** Tipo de cuenta: tabla, tabla de abonos y columnas propias. */
    private enum Tipo {
        COBRAR("cuenta_cobrar", "id_cuenta_cobrar", "pago_cliente", "cliente", "id_cliente", "nombre", "venta",
            "id_venta", "nro_venta", "fecha_emision"),
        PAGAR("cuenta_pagar", "id_cuenta_pagar", "pago_proveedor", "proveedor", "id_proveedor", "razon_social",
            "compra", "id_compra", "nro_compra", "fecha_compra");

        final String tabla, id, pagos, tercero, idTercero, nombre, doc, idDoc, nroDoc, emision;

        Tipo(String tabla, String id, String pagos, String tercero, String idTercero, String nombre, String doc,
             String idDoc, String nroDoc, String emision) {
            this.tabla = tabla;
            this.id = id;
            this.pagos = pagos;
            this.tercero = tercero;
            this.idTercero = idTercero;
            this.nombre = nombre;
            this.doc = doc;
            this.idDoc = idDoc;
            this.nroDoc = nroDoc;
            this.emision = emision;
        }

        /** cuenta_pagar no tiene fecha de emision: se toma la de la compra. */
        String emision() {
            return this == COBRAR ? "c.fecha_emision" : "d.fecha_compra";
        }
    }

    public record CuentaFila(Integer id, Integer idDocumento, String documento, Integer idTercero, String tercero,
                             String telefono, BigDecimal montoTotal, BigDecimal saldo, LocalDate fechaEmision,
                             LocalDate fechaVencimiento, String estado, int diasVencida) {
    }

    public record Abono(Integer id, LocalDateTime fecha, BigDecimal monto, String metodo, String referencia,
                        String usuario) {
    }

    public record CuentaDetalle(CuentaFila cuenta, List<Abono> abonos) {
    }

    public record Deudor(Integer id, String nombre, int cuentas, BigDecimal saldo, BigDecimal vencido) {
    }

    public record ResumenCuentas(BigDecimal saldo, BigDecimal vencido, int cuentasAbiertas, int vencidas,
                                 BigDecimal cobradoMes, List<Deudor> principales) {
    }

    public record ListadoCuentas(List<CuentaFila> cuentas, ResumenCuentas resumen) {
    }

    public record AbonoSolicitud(BigDecimal monto, String metodo, String referencia) {
    }

    /* =============================== consultas =============================== */

    private String select(Tipo t) {
        return "SELECT c." + t.id + ", d." + t.idDoc + ", d." + t.nroDoc + ", x." + t.idTercero + ", x." + t.nombre
            + ", x.telefono, c.monto_total, c.saldo, " + t.emision() + ", c.fecha_vencimiento, c.estado,"
            + " GREATEST(? - c.fecha_vencimiento, 0)::int"
            + " FROM triguero." + t.tabla + " c"
            + " JOIN triguero." + t.doc + " d ON d." + t.idDoc + " = c." + t.idDoc
            + " JOIN triguero." + t.tercero + " x ON x." + t.idTercero + " = c." + t.idTercero;
    }

    private static CuentaFila fila(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new CuentaFila(rs.getInt(1), rs.getInt(2), rs.getString(3), rs.getInt(4), rs.getString(5),
            rs.getString(6), rs.getBigDecimal(7), rs.getBigDecimal(8), rs.getObject(9, LocalDate.class),
            rs.getObject(10, LocalDate.class), rs.getString(11), rs.getInt(12));
    }

    /** Marca como VENCIDA la cuenta con saldo y fecha pasada. */
    @Transactional
    public void marcarVencidas() {
        LocalDate hoy = CotizacionService.hoy();
        for (Tipo t : Tipo.values()) {
            jdbc.update("UPDATE triguero." + t.tabla + " SET estado = 'VENCIDA' WHERE saldo > 0"
                + " AND fecha_vencimiento < ? AND estado IN ('PENDIENTE', 'PARCIAL')", hoy);
        }
    }

    @Transactional
    public ListadoCuentas listarCobrar(String filtro, String q, Integer idCliente) {
        return listar(Tipo.COBRAR, filtro, q, idCliente);
    }

    @Transactional
    public ListadoCuentas listarPagar(String filtro, String q, Integer idProveedor) {
        return listar(Tipo.PAGAR, filtro, q, idProveedor);
    }

    private ListadoCuentas listar(Tipo t, String filtro, String q, Integer idTercero) {
        marcarVencidas();
        LocalDate hoy = CotizacionService.hoy();
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> args = new ArrayList<>(List.of(hoy));
        String f = filtro == null || filtro.isBlank() ? "ABIERTAS" : filtro;
        switch (f) {
            case "ABIERTAS" -> where.append(" AND c.saldo > 0");
            case "VENCIDA", "PAGADA", "PARCIAL", "PENDIENTE" -> {
                where.append(" AND c.estado = ?");
                args.add(f);
            }
            case "TODAS" -> { }
            default -> throw NegocioException.invalido("Filtro no valido: " + f);
        }
        if (idTercero != null) {
            where.append(" AND c.").append(t.idTercero).append(" = ?");
            args.add(idTercero);
        }
        if (q != null && !q.isBlank()) {
            where.append(" AND lower(x.").append(t.nombre).append(" || ' ' || d.").append(t.nroDoc).append(") LIKE ?");
            args.add("%" + q.trim().toLowerCase() + "%");
        }
        List<CuentaFila> filas = jdbc.query(select(t) + where
            + " ORDER BY (c.saldo > 0) DESC, c.fecha_vencimiento, c." + t.id + " DESC LIMIT 300",
            (rs, i) -> fila(rs), args.toArray());

        ResumenCuentas r = jdbc.queryForObject("SELECT COALESCE(SUM(saldo), 0),"
            + " COALESCE(SUM(saldo) FILTER (WHERE fecha_vencimiento < ?), 0),"
            + " COUNT(*) FILTER (WHERE saldo > 0)::int,"
            + " COUNT(*) FILTER (WHERE saldo > 0 AND fecha_vencimiento < ?)::int,"
            + " (SELECT COALESCE(SUM(monto), 0) FROM triguero." + t.pagos + " WHERE fecha >= ?)"
            + " FROM triguero." + t.tabla + " WHERE saldo > 0",
            (rs, i) -> new ResumenCuentas(rs.getBigDecimal(1), rs.getBigDecimal(2), rs.getInt(3), rs.getInt(4),
                rs.getBigDecimal(5), null), hoy, hoy, hoy.withDayOfMonth(1).atStartOfDay());
        List<Deudor> principales = jdbc.query("SELECT x." + t.idTercero + ", x." + t.nombre + ", COUNT(*)::int,"
            + " SUM(c.saldo), COALESCE(SUM(c.saldo) FILTER (WHERE c.fecha_vencimiento < ?), 0)"
            + " FROM triguero." + t.tabla + " c JOIN triguero." + t.tercero + " x ON x." + t.idTercero + " = c."
            + t.idTercero + " WHERE c.saldo > 0 GROUP BY 1, 2 ORDER BY 4 DESC LIMIT 6",
            (rs, i) -> new Deudor(rs.getInt(1), rs.getString(2), rs.getInt(3), rs.getBigDecimal(4),
                rs.getBigDecimal(5)), hoy);
        return new ListadoCuentas(filas, new ResumenCuentas(r.saldo(), r.vencido(), r.cuentasAbiertas(),
            r.vencidas(), r.cobradoMes(), principales));
    }

    @Transactional(readOnly = true)
    public CuentaDetalle detalleCobrar(Integer id) {
        return detalle(Tipo.COBRAR, id);
    }

    @Transactional(readOnly = true)
    public CuentaDetalle detallePagar(Integer id) {
        return detalle(Tipo.PAGAR, id);
    }

    private CuentaDetalle detalle(Tipo t, Integer id) {
        List<CuentaFila> f = jdbc.query(select(t) + " WHERE c." + t.id + " = ?", (rs, i) -> fila(rs),
            CotizacionService.hoy(), id);
        if (f.isEmpty()) {
            throw NegocioException.noEncontrado("Cuenta");
        }
        List<Abono> abonos = jdbc.query("SELECT a.id_" + t.pagos + ", a.fecha, a.monto, a.metodo, a.referencia,"
            + " u.nombre_completo FROM triguero." + t.pagos + " a LEFT JOIN triguero.usuario u"
            + " ON u.id_usuario = a.id_usuario WHERE a." + t.id + " = ? ORDER BY a.fecha, 1",
            (rs, i) -> new Abono(rs.getInt(1), rs.getObject(2, LocalDateTime.class), rs.getBigDecimal(3),
                rs.getString(4), rs.getString(5), rs.getString(6)), id);
        return new CuentaDetalle(f.get(0), abonos);
    }

    /* =============================== abonos =============================== */

    @Transactional
    public CuentaDetalle cobrar(Integer id, AbonoSolicitud s, UsuarioAutenticado autor) {
        if (!METODOS_COBRO.contains(s.metodo())) {
            throw NegocioException.invalido("Metodo de cobro no valido");
        }
        return abonar(Tipo.COBRAR, id, s, autor);
    }

    @Transactional
    public CuentaDetalle pagar(Integer id, AbonoSolicitud s, UsuarioAutenticado autor) {
        if (!METODOS_PAGO.contains(s.metodo())) {
            throw NegocioException.invalido("Metodo de pago no valido");
        }
        return abonar(Tipo.PAGAR, id, s, autor);
    }

    private CuentaDetalle abonar(Tipo t, Integer id, AbonoSolicitud s, UsuarioAutenticado autor) {
        List<Object[]> r = jdbc.query("SELECT saldo, fecha_vencimiento FROM triguero." + t.tabla + " WHERE " + t.id
            + " = ? FOR UPDATE", (rs, i) -> new Object[] {rs.getBigDecimal(1), rs.getObject(2, LocalDate.class)}, id);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Cuenta");
        }
        BigDecimal saldo = (BigDecimal) r.get(0)[0];
        if (saldo.signum() == 0) {
            throw NegocioException.conflicto("La cuenta ya esta pagada");
        }
        BigDecimal monto = s.monto() == null ? BigDecimal.ZERO : s.monto().setScale(2, RoundingMode.HALF_UP);
        if (monto.signum() <= 0) {
            throw NegocioException.invalido("El monto debe ser mayor a cero");
        }
        if (monto.compareTo(saldo) > 0) {
            throw NegocioException.invalido("El monto (Bs " + monto + ") supera el saldo (Bs " + saldo + ")");
        }
        String ref = TercerosService.vacio(s.referencia());
        jdbc.update("INSERT INTO triguero." + t.pagos + " (" + t.id + ", id_usuario, fecha, monto, metodo, referencia)"
            + " VALUES (?, ?, ?, ?, ?, ?)", id, autor.id(), CotizacionService.ahora(), monto, s.metodo(),
            ref != null && ref.length() > 50 ? ref.substring(0, 50) : ref);
        BigDecimal nuevo = saldo.subtract(monto);
        boolean vencida = ((LocalDate) r.get(0)[1]).isBefore(CotizacionService.hoy());
        String estado = nuevo.signum() == 0 ? "PAGADA" : vencida ? "VENCIDA" : "PARCIAL";
        jdbc.update("UPDATE triguero." + t.tabla + " SET saldo = ?, estado = ? WHERE " + t.id + " = ?",
            nuevo, estado, id);
        Map<String, Object> det = new LinkedHashMap<>();
        det.put("cuenta", id);
        det.put("monto", monto);
        det.put("metodo", s.metodo());
        det.put("saldoAnterior", saldo);
        det.put("saldoNuevo", nuevo);
        bitacora.registrar(autor.id(), "CREAR", t.pagos, id.longValue(), det);
        return detalle(t, id);
    }
}
