package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.dto.CotizacionDtos.Pagina;
import bo.com.triguero.sistema.dto.PedidoDtos.PagoDto;
import bo.com.triguero.sistema.dto.PedidoDtos.PagoSolicitud;
import bo.com.triguero.sistema.dto.PedidoDtos.PedidoDetalle;
import bo.com.triguero.sistema.dto.PedidoDtos.PedidoFila;
import bo.com.triguero.sistema.dto.PedidoDtos.PedidoSolicitud;
import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.Roles;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/**
 * Solicitudes de pedido con adelantos y pagos parciales.
 *  - VENDEDOR: solicita pedidos desde sus cotizaciones vigentes y consulta solo los suyos.
 *  - ADMINISTRADOR / ASESOR: validan, anulan y registran adelantos y pagos.
 * El saldo se actualiza en la misma transaccion que el pago, con la fila del
 * pedido bloqueada para evitar cobros duplicados.
 */
@Service
public class PedidoService {

    /** Adelanto sugerido al registrar el primer cobro (formato PAGOS_VIGUETAS). */
    public static final BigDecimal TASA_ADELANTO = new BigDecimal("0.20");
    private static final Set<String> ESTADOS = Set.of("SOLICITADO", "VALIDADO", "ANULADO");

    private final JdbcTemplate jdbc;
    private final CotizacionService cotizaciones;
    private final BitacoraService bitacora;
    private final TercerosService terceros;

    public PedidoService(JdbcTemplate jdbc, CotizacionService cotizaciones, BitacoraService bitacora,
                         TercerosService terceros) {
        this.jdbc = jdbc;
        this.cotizaciones = cotizaciones;
        this.bitacora = bitacora;
        this.terceros = terceros;
    }

    private static final String SELECT_FILA = """
        SELECT p.id_pedido, p.nro_pedido, p.id_cotizacion, c.nro_cotizacion, c.tipo, cl.nombre, u.nombre_completo,
               p.fecha_solicitud, p.total, p.total_pagado, p.saldo, p.estado,
               CASE WHEN p.saldo = 0 THEN 'PAGADO' WHEN p.total_pagado > 0 THEN 'PARCIAL' ELSE 'PENDIENTE' END
          FROM triguero.pedido p
          JOIN triguero.cotizacion c ON c.id_cotizacion = p.id_cotizacion
          JOIN triguero.cliente cl ON cl.id_cliente = p.id_cliente
          JOIN triguero.usuario u ON u.id_usuario = p.id_usuario
        """;

    private static PedidoFila fila(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new PedidoFila(rs.getInt(1), rs.getString(2), rs.getInt(3), rs.getString(4), rs.getString(5),
            rs.getString(6), rs.getString(7), rs.getObject(8, LocalDateTime.class), rs.getBigDecimal(9),
            rs.getBigDecimal(10), rs.getBigDecimal(11), rs.getString(12), rs.getString(13));
    }

    /* --------------------------- solicitar --------------------------- */

    @Transactional
    public PedidoDetalle solicitar(PedidoSolicitud s, UsuarioAutenticado autor) {
        cotizaciones.vencer();
        record Cot(Integer id, Integer idUsuario, Integer idCliente, String estado, BigDecimal total, String nro) {
        }
        List<Cot> r = jdbc.query("""
            SELECT id_cotizacion, id_usuario, id_cliente, estado, total, nro_cotizacion
              FROM triguero.cotizacion WHERE id_cotizacion = ? FOR UPDATE
            """, (rs, i) -> new Cot(rs.getInt(1), rs.getInt(2), (Integer) rs.getObject(3), rs.getString(4),
            rs.getBigDecimal(5), rs.getString(6)), s.idCotizacion());
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Cotizacion");
        }
        Cot c = r.get(0);
        CotizacionService.verificarAcceso(c.idUsuario(), autor);
        if (!"PENDIENTE".equals(c.estado()) && !"ACEPTADA".equals(c.estado())) {
            throw NegocioException.conflicto("La cotizacion esta " + c.estado()
                + "; solo una cotizacion vigente (pendiente o aceptada) puede convertirse en pedido");
        }
        if (c.idCliente() == null) {
            throw NegocioException.invalido("Asigne un cliente a la cotizacion antes de solicitar el pedido");
        }
        Integer existe = jdbc.queryForObject("SELECT COUNT(*) FROM triguero.pedido WHERE id_cotizacion = ?",
            Integer.class, c.id());
        if (existe != null && existe > 0) {
            throw NegocioException.conflicto("La cotizacion " + c.nro() + " ya tiene un pedido");
        }
        Long sec = jdbc.queryForObject("SELECT nextval('triguero.seq_nro_pedido')", Long.class);
        String nro = String.format("PED-%d-%06d", CotizacionService.hoy().getYear(), sec);
        Integer id = jdbc.queryForObject("""
            INSERT INTO triguero.pedido (nro_pedido, id_cotizacion, id_cliente, id_usuario, fecha_solicitud, total,
                                         total_pagado, saldo, estado, observacion)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'SOLICITADO', ?) RETURNING id_pedido
            """, Integer.class, nro, c.id(), c.idCliente(), autor.id(), CotizacionService.ahora(), c.total(),
            c.total(), s.observacion() == null || s.observacion().isBlank() ? null : s.observacion().trim());
        jdbc.update("UPDATE triguero.cotizacion SET estado = 'CONVERTIDA' WHERE id_cotizacion = ?", c.id());
        bitacora.registrar(autor.id(), "CREAR", "pedido", id.longValue(),
            Map.of("nro", nro, "cotizacion", c.nro(), "total", c.total()));
        return obtener(id, autor);
    }

    /* --------------------------- consulta --------------------------- */

    @Transactional(readOnly = true)
    public Pagina<PedidoFila> listar(String estado, String q, int pagina, int tamanio, UsuarioAutenticado u) {
        int tam = Math.min(Math.max(tamanio, 1), 100);
        int pag = Math.max(pagina, 0);
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> args = new ArrayList<>();
        if (Roles.esVendedor(u)) {
            where.append(" AND p.id_usuario = ?");
            args.add(u.id());
        }
        if (estado != null && !estado.isBlank()) {
            if (ESTADOS.contains(estado)) {
                where.append(" AND p.estado = ?");
                args.add(estado);
            } else if ("CON_SALDO".equals(estado)) {
                where.append(" AND p.estado <> 'ANULADO' AND p.saldo > 0");
            } else {
                throw NegocioException.invalido("Estado no valido: " + estado);
            }
        }
        if (q != null && !q.isBlank()) {
            where.append(" AND (lower(p.nro_pedido) LIKE ? OR lower(c.nro_cotizacion) LIKE ? OR lower(cl.nombre) LIKE ?)");
            String patron = "%" + q.trim().toLowerCase() + "%";
            args.add(patron);
            args.add(patron);
            args.add(patron);
        }
        String desde = SELECT_FILA.substring(SELECT_FILA.indexOf("  FROM"));
        Long total = jdbc.queryForObject("SELECT COUNT(*) " + desde + where, Long.class, args.toArray());
        List<Object> a = new ArrayList<>(args);
        a.add(tam);
        a.add((long) pag * tam);
        List<PedidoFila> filas = jdbc.query(SELECT_FILA + where
            + " ORDER BY p.fecha_solicitud DESC, p.id_pedido DESC LIMIT ? OFFSET ?", (rs, i) -> fila(rs), a.toArray());
        return new Pagina<>(filas, total == null ? 0 : total, pag, tam);
    }

    @Transactional(readOnly = true)
    public PedidoDetalle obtener(Integer id, UsuarioAutenticado u) {
        List<Object[]> extra = new ArrayList<>();
        List<PedidoFila> r = jdbc.query(SELECT_FILA.replace("CASE WHEN", "p.id_usuario, cl.telefono, uv.nombre_completo, "
                + "p.fecha_validacion, p.observacion, CASE WHEN")
                .replace("JOIN triguero.usuario u ON u.id_usuario = p.id_usuario",
                    "JOIN triguero.usuario u ON u.id_usuario = p.id_usuario "
                        + "LEFT JOIN triguero.usuario uv ON uv.id_usuario = p.id_usuario_valida")
                + " WHERE p.id_pedido = ?",
            (rs, i) -> {
                extra.add(new Object[] {rs.getInt(13), rs.getString(14), rs.getString(15),
                    rs.getObject(16, LocalDateTime.class), rs.getString(17)});
                return new PedidoFila(rs.getInt(1), rs.getString(2), rs.getInt(3), rs.getString(4), rs.getString(5),
                    rs.getString(6), rs.getString(7), rs.getObject(8, LocalDateTime.class), rs.getBigDecimal(9),
                    rs.getBigDecimal(10), rs.getBigDecimal(11), rs.getString(12), rs.getString(18));
            }, id);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Pedido");
        }
        Object[] e = extra.get(0);
        if (Roles.esVendedor(u) && !u.id().equals(e[0])) {
            throw new NegocioException(HttpStatus.FORBIDDEN, "Solo puede consultar sus propios pedidos");
        }
        PedidoFila f = r.get(0);
        List<PagoDto> pagos = jdbc.query("""
            SELECT pp.id_pago_pedido, pp.fecha, pp.tipo, pp.monto, pp.metodo, pp.referencia, u.nombre_completo
              FROM triguero.pago_pedido pp JOIN triguero.usuario u ON u.id_usuario = pp.id_usuario
             WHERE pp.id_pedido = ? ORDER BY pp.fecha, pp.id_pago_pedido
            """, (rs, i) -> new PagoDto(rs.getInt(1), rs.getObject(2, LocalDateTime.class), rs.getString(3),
            rs.getBigDecimal(4), rs.getString(5), rs.getString(6), rs.getString(7)), id);
        BigDecimal sugerido = f.total().multiply(TASA_ADELANTO).setScale(2, RoundingMode.HALF_UP).min(f.saldo());
        return new PedidoDetalle(f, (String) e[1], (String) e[2], (LocalDateTime) e[3], (String) e[4], sugerido, pagos);
    }

    /* --------------------------- gestion --------------------------- */

    private record Bloqueado(String estado, BigDecimal total, BigDecimal pagado, BigDecimal saldo, String nro) {
    }

    private Bloqueado bloquear(Integer id) {
        List<Bloqueado> r = jdbc.query(
            "SELECT estado, total, total_pagado, saldo, nro_pedido FROM triguero.pedido WHERE id_pedido = ? FOR UPDATE",
            (rs, i) -> new Bloqueado(rs.getString(1), rs.getBigDecimal(2), rs.getBigDecimal(3), rs.getBigDecimal(4),
                rs.getString(5)), id);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Pedido");
        }
        return r.get(0);
    }

    /** Un pedido vendido se cobra desde Cuentas por cobrar. */
    private boolean vendido(Integer idPedido) {
        Integer n = jdbc.queryForObject("""
            SELECT COUNT(*) FROM triguero.venta v JOIN triguero.pedido p ON p.id_cotizacion = v.id_cotizacion
             WHERE p.id_pedido = ? AND v.estado <> 'ANULADA'
            """, Integer.class, idPedido);
        return n != null && n > 0;
    }

    /** Validacion final del pedido (ADMINISTRADOR o ASESOR). */
    @Transactional
    public PedidoDetalle validar(Integer id, UsuarioAutenticado autor) {
        Bloqueado p = bloquear(id);
        if (!"SOLICITADO".equals(p.estado())) {
            throw NegocioException.conflicto("El pedido esta " + p.estado() + "; solo se valida un pedido SOLICITADO");
        }
        jdbc.update("""
            UPDATE triguero.pedido SET estado = 'VALIDADO', id_usuario_valida = ?, fecha_validacion = ?
             WHERE id_pedido = ?
            """, autor.id(), CotizacionService.ahora(), id);
        bitacora.registrar(autor.id(), "MODIFICAR", "pedido", id.longValue(), Map.of("nro", p.nro(), "estado", "VALIDADO"));
        // Regla comercial: con mas de 4 compras (pedidos validados) el cliente pasa a FIJO (frecuente).
        Integer idCliente = jdbc.queryForObject("SELECT id_cliente FROM triguero.pedido WHERE id_pedido = ?",
            Integer.class, id);
        terceros.promoverSiEsFrecuente(idCliente, autor.id());
        return obtener(id, autor);
    }

    @Transactional
    public PedidoDetalle anular(Integer id, UsuarioAutenticado autor) {
        Bloqueado p = bloquear(id);
        if ("ANULADO".equals(p.estado())) {
            throw NegocioException.conflicto("El pedido ya esta anulado");
        }
        if (vendido(id)) {
            throw NegocioException.conflicto("El pedido ya fue vendido; anule primero la venta");
        }
        if (p.pagado().signum() > 0) {
            throw NegocioException.conflicto("El pedido tiene pagos registrados por " + p.pagado()
                + " Bs; no puede anularse");
        }
        jdbc.update("UPDATE triguero.pedido SET estado = 'ANULADO' WHERE id_pedido = ?", id);
        bitacora.registrar(autor.id(), "ANULAR", "pedido", id.longValue(), Map.of("nro", p.nro()));
        return obtener(id, autor);
    }

    /** Registra un adelanto o pago parcial y actualiza el saldo en la misma transaccion. */
    @Transactional
    public PedidoDetalle registrarPago(Integer id, PagoSolicitud s, UsuarioAutenticado autor) {
        Bloqueado p = bloquear(id);
        if ("ANULADO".equals(p.estado())) {
            throw NegocioException.conflicto("No se pueden registrar pagos en un pedido anulado");
        }
        if (p.saldo().signum() == 0) {
            throw NegocioException.conflicto("El pedido ya esta pagado");
        }
        if (vendido(id)) {
            throw NegocioException.conflicto("El pedido ya fue vendido: registre el cobro en Cuentas por cobrar");
        }
        BigDecimal monto = s.monto().setScale(2, RoundingMode.HALF_UP);
        if (monto.compareTo(p.saldo()) > 0) {
            throw NegocioException.invalido("El monto (Bs " + monto + ") supera el saldo pendiente (Bs " + p.saldo() + ")");
        }
        Integer idPago = jdbc.queryForObject("""
            INSERT INTO triguero.pago_pedido (id_pedido, id_usuario, fecha, tipo, monto, metodo, referencia)
            VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id_pago_pedido
            """, Integer.class, id, autor.id(), CotizacionService.ahora(), s.tipo(), monto, s.metodo(),
            s.referencia() == null || s.referencia().isBlank() ? null : s.referencia().trim());
        jdbc.update("UPDATE triguero.pedido SET total_pagado = total_pagado + ?, saldo = saldo - ? WHERE id_pedido = ?",
            monto, monto, id);
        Map<String, Object> det = new LinkedHashMap<>();
        det.put("pedido", p.nro());
        det.put("pago", idPago);
        det.put("tipo", s.tipo());
        det.put("monto", monto);
        det.put("saldoAnterior", p.saldo());
        det.put("saldoNuevo", p.saldo().subtract(monto));
        bitacora.registrar(autor.id(), "CREAR", "pago_pedido", idPago.longValue(), det);
        return obtener(id, autor);
    }
}
