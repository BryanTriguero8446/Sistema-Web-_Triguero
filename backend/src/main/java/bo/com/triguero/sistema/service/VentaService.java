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

import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.dto.CotizacionDtos.Pagina;
import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.Roles;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/**
 * Punto de venta. La venta es la que descuenta el stock (salida VENTA en el Kardex)
 * y guarda el costo promedio de cada linea para calcular la utilidad (RN-09).
 * El despacho es solo un respaldo de la entrega.
 * <ul>
 *   <li>Venta directa en mostrador, por telefono o WhatsApp.</li>
 *   <li>Venta desde un pedido validado o desde una cotizacion vigente.</li>
 *   <li>Credito solo para clientes fijos con credito habilitado, de 0 a 3 dias y
 *       dentro del limite (RN-10): genera la cuenta por cobrar.</li>
 *   <li>Las ventas no se eliminan: se anulan y el stock vuelve (RN-16).</li>
 * </ul>
 */
@Service
public class VentaService {

    static final BigDecimal CERO = BigDecimal.ZERO.setScale(2);
    private static final Set<String> CANALES = Set.of("MOSTRADOR", "TELEFONO", "WHATSAPP");
    private static final Set<String> PAGOS = Set.of("CONTADO", "TRANSFERENCIA", "CREDITO");
    private static final Set<String> ESTADOS = Set.of("REGISTRADA", "DESPACHADA", "ANULADA");

    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;

    private final ReglasCantidad reglasCantidad;

    public VentaService(JdbcTemplate jdbc, BitacoraService bitacora, ReglasCantidad reglasCantidad) {
        this.jdbc = jdbc;
        this.bitacora = bitacora;
        this.reglasCantidad = reglasCantidad;
    }

    /* ================================ DTOs ================================ */

    public record ItemSolicitud(Integer idProducto, BigDecimal cantidad) {
    }

    public record VentaSolicitud(Integer idCliente, String canal, String tipoPago, BigDecimal descuento,
                                 String observacion, List<ItemSolicitud> items) {
    }

    public record VentaFila(Integer id, String nro, LocalDateTime fecha, Integer idCliente, String cliente,
                            String canal, String tipoPago, BigDecimal total, BigDecimal utilidad, String estado,
                            String vendedor, String origen, BigDecimal saldoCredito) {
    }

    public record LineaVenta(String codigo, String producto, String unidad, BigDecimal cantidad,
                             BigDecimal precioUnitario, BigDecimal subtotal, BigDecimal costoUnitario) {
    }

    public record CreditoVenta(Integer id, BigDecimal montoTotal, BigDecimal saldo, LocalDate fechaVencimiento,
                               String estado) {
    }

    public record VentaDetalle(VentaFila venta, String ciNit, String telefono, String direccion,
                               BigDecimal subtotal, BigDecimal descuento, BigDecimal transporte,
                               BigDecimal costoTotal, String observacion, List<LineaVenta> lineas,
                               CreditoVenta credito) {
    }

    public record ResumenVentas(int cantidad, BigDecimal total, BigDecimal contado, BigDecimal credito,
                                BigDecimal utilidad) {
    }

    public record ListadoVentas(Pagina<VentaFila> pagina, ResumenVentas resumen) {
    }

    /** Pedido validado o cotizacion vigente que todavia no se vendio. */
    public record Convertible(String origen, Integer id, String nro, String tipo, Integer idCliente, String cliente,
                              BigDecimal total, BigDecimal saldo, boolean creditoDisponible, LocalDateTime fecha) {
    }

    /* =============================== consultas =============================== */

    private static final String SELECT = """
        SELECT v.id_venta, v.nro_venta, v.fecha, v.id_cliente, COALESCE(cl.nombre, 'Cliente eventual'), v.canal,
               v.tipo_pago, v.total, v.utilidad, v.estado, u.nombre_completo,
               COALESCE(pe.nro_pedido, co.nro_cotizacion), cc.saldo
          FROM triguero.venta v
          LEFT JOIN triguero.cliente cl ON cl.id_cliente = v.id_cliente
          LEFT JOIN triguero.usuario u ON u.id_usuario = v.id_usuario
          LEFT JOIN triguero.cotizacion co ON co.id_cotizacion = v.id_cotizacion
          LEFT JOIN triguero.pedido pe ON pe.id_cotizacion = v.id_cotizacion
          LEFT JOIN triguero.cuenta_cobrar cc ON cc.id_venta = v.id_venta
        """;

    private static VentaFila fila(java.sql.ResultSet rs, boolean admin) throws java.sql.SQLException {
        return new VentaFila(rs.getInt(1), rs.getString(2), rs.getObject(3, LocalDateTime.class),
            (Integer) rs.getObject(4), rs.getString(5), rs.getString(6), rs.getString(7), rs.getBigDecimal(8),
            admin ? rs.getBigDecimal(9) : null, rs.getString(10), rs.getString(11), rs.getString(12),
            rs.getBigDecimal(13));
    }

    @Transactional(readOnly = true)
    public ListadoVentas listar(LocalDate desde, LocalDate hasta, String estado, String tipoPago, String q,
                                int pagina, int tamanio, UsuarioAutenticado u) {
        LocalDate d = desde == null ? CotizacionService.hoy() : desde;
        LocalDate h = hasta == null ? d : hasta;
        if (h.isBefore(d)) {
            throw NegocioException.invalido("La fecha final no puede ser anterior a la inicial");
        }
        StringBuilder where = new StringBuilder(" WHERE v.fecha >= ? AND v.fecha < ?");
        List<Object> args = new ArrayList<>(List.of(d.atStartOfDay(), h.plusDays(1).atStartOfDay()));
        if (estado != null && !estado.isBlank()) {
            if (!ESTADOS.contains(estado)) {
                throw NegocioException.invalido("Estado no valido: " + estado);
            }
            where.append(" AND v.estado = ?");
            args.add(estado);
        }
        if (tipoPago != null && !tipoPago.isBlank()) {
            if (!PAGOS.contains(tipoPago)) {
                throw NegocioException.invalido("Tipo de pago no valido: " + tipoPago);
            }
            where.append(" AND v.tipo_pago = ?");
            args.add(tipoPago);
        }
        if (q != null && !q.isBlank()) {
            where.append(" AND lower(v.nro_venta || ' ' || COALESCE(cl.nombre, '') || ' ' || COALESCE(cl.ci_nit, '')"
                + " || ' ' || COALESCE(pe.nro_pedido, co.nro_cotizacion, '')) LIKE ?");
            args.add("%" + q.trim().toLowerCase() + "%");
        }
        int tam = Math.max(1, Math.min(tamanio, 100));
        int pag = Math.max(0, pagina);
        boolean admin = Roles.esAdmin(u);
        Object[] a = args.toArray();
        ResumenVentas resumen = jdbc.queryForObject("""
            SELECT COUNT(*) FILTER (WHERE v.estado <> 'ANULADA')::int,
                   COALESCE(SUM(v.total) FILTER (WHERE v.estado <> 'ANULADA'), 0),
                   COALESCE(SUM(v.total) FILTER (WHERE v.estado <> 'ANULADA' AND v.tipo_pago <> 'CREDITO'), 0),
                   COALESCE(SUM(v.total) FILTER (WHERE v.estado <> 'ANULADA' AND v.tipo_pago = 'CREDITO'), 0),
                   COALESCE(SUM(v.utilidad) FILTER (WHERE v.estado <> 'ANULADA'), 0),
                   COUNT(*)
            """ + SELECT.substring(SELECT.indexOf("  FROM")) + where, (rs, i) -> new ResumenVentas(rs.getInt(1),
            rs.getBigDecimal(2), rs.getBigDecimal(3), rs.getBigDecimal(4), admin ? rs.getBigDecimal(5) : null), a);
        Long total = jdbc.queryForObject("SELECT COUNT(*)" + SELECT.substring(SELECT.indexOf("  FROM")) + where,
            Long.class, a);
        List<Object> conPagina = new ArrayList<>(args);
        conPagina.add(tam);
        conPagina.add(pag * tam);
        List<VentaFila> filas = jdbc.query(SELECT + where + " ORDER BY v.fecha DESC, v.id_venta DESC LIMIT ? OFFSET ?",
            (rs, i) -> fila(rs, admin), conPagina.toArray());
        return new ListadoVentas(new Pagina<>(filas, total == null ? 0 : total, pag, tam), resumen);
    }

    @Transactional(readOnly = true)
    public VentaDetalle detalle(Integer id, UsuarioAutenticado u) {
        boolean admin = Roles.esAdmin(u);
        List<VentaFila> f = jdbc.query(SELECT + " WHERE v.id_venta = ?", (rs, i) -> fila(rs, admin), id);
        if (f.isEmpty()) {
            throw NegocioException.noEncontrado("Venta");
        }
        Object[] extra = jdbc.queryForObject("""
            SELECT cl.ci_nit, cl.telefono, cl.direccion, v.descuento, v.costo_total, v.observacion,
                   COALESCE(co.costo_transporte, 0)
              FROM triguero.venta v
              LEFT JOIN triguero.cliente cl ON cl.id_cliente = v.id_cliente
              LEFT JOIN triguero.cotizacion co ON co.id_cotizacion = v.id_cotizacion
             WHERE v.id_venta = ?
            """, (rs, i) -> new Object[] {rs.getString(1), rs.getString(2), rs.getString(3), rs.getBigDecimal(4),
            rs.getBigDecimal(5), rs.getString(6), rs.getBigDecimal(7)}, id);
        List<LineaVenta> lineas = jdbc.query("""
            SELECT p.codigo, p.nombre, um.abreviatura, d.cantidad, d.precio_unitario, d.subtotal, d.costo_unitario
              FROM triguero.detalle_venta d
              JOIN triguero.producto p ON p.id_producto = d.id_producto
              JOIN triguero.unidad_medida um ON um.id_unidad = p.id_unidad
             WHERE d.id_venta = ? ORDER BY d.id_detalle_venta
            """, (rs, i) -> new LineaVenta(rs.getString(1), rs.getString(2), rs.getString(3), rs.getBigDecimal(4),
            rs.getBigDecimal(5), rs.getBigDecimal(6), admin ? rs.getBigDecimal(7) : null), id);
        BigDecimal subtotal = lineas.stream().map(LineaVenta::subtotal).reduce(CERO, BigDecimal::add);
        BigDecimal transporte = (BigDecimal) extra[6];
        if (lineas.isEmpty()) {
            // Venta de viguetas: el importe es el de la cotizacion de prefabricados.
            subtotal = f.get(0).total().add((BigDecimal) extra[3]).subtract(transporte);
        }
        List<CreditoVenta> cr = jdbc.query("""
            SELECT id_cuenta_cobrar, monto_total, saldo, fecha_vencimiento, estado
              FROM triguero.cuenta_cobrar WHERE id_venta = ?
            """, (rs, i) -> new CreditoVenta(rs.getInt(1), rs.getBigDecimal(2), rs.getBigDecimal(3),
            rs.getObject(4, LocalDate.class), rs.getString(5)), id);
        return new VentaDetalle(f.get(0), (String) extra[0], (String) extra[1], (String) extra[2], subtotal,
            (BigDecimal) extra[3], transporte, admin ? (BigDecimal) extra[4] : null, (String) extra[5], lineas,
            cr.isEmpty() ? null : cr.get(0));
    }

    /** Pedidos validados y cotizaciones vigentes (sin pedido) que aun no tienen venta. */
    @Transactional(readOnly = true)
    public List<Convertible> convertibles() {
        List<Convertible> r = new ArrayList<>(jdbc.query("""
            SELECT 'PEDIDO', p.id_pedido, p.nro_pedido, c.tipo, cl.id_cliente, cl.nombre, p.total, p.saldo,
                   (cl.tipo_cliente = 'FIJO' AND cl.credito_habilitado), p.fecha_validacion
              FROM triguero.pedido p
              JOIN triguero.cotizacion c ON c.id_cotizacion = p.id_cotizacion
              JOIN triguero.cliente cl ON cl.id_cliente = p.id_cliente
             WHERE p.estado = 'VALIDADO'
               AND NOT EXISTS (SELECT 1 FROM triguero.venta v WHERE v.id_cotizacion = p.id_cotizacion)
             ORDER BY p.fecha_validacion
            """, (rs, i) -> convertible(rs)));
        r.addAll(jdbc.query("""
            SELECT 'COTIZACION', c.id_cotizacion, c.nro_cotizacion, c.tipo, cl.id_cliente,
                   COALESCE(cl.nombre, 'Cliente eventual'), c.total, c.total,
                   COALESCE(cl.tipo_cliente = 'FIJO' AND cl.credito_habilitado, FALSE), c.fecha
              FROM triguero.cotizacion c
              LEFT JOIN triguero.cliente cl ON cl.id_cliente = c.id_cliente
             WHERE c.tipo = 'GENERAL' AND c.estado IN ('PENDIENTE', 'ACEPTADA') AND c.fecha_validez >= ?
               AND NOT EXISTS (SELECT 1 FROM triguero.pedido p WHERE p.id_cotizacion = c.id_cotizacion)
               AND NOT EXISTS (SELECT 1 FROM triguero.venta v WHERE v.id_cotizacion = c.id_cotizacion)
             ORDER BY c.fecha DESC LIMIT 30
            """, (rs, i) -> convertible(rs), CotizacionService.hoy()));
        return r;
    }

    private static Convertible convertible(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new Convertible(rs.getString(1), rs.getInt(2), rs.getString(3), rs.getString(4),
            (Integer) rs.getObject(5), rs.getString(6), rs.getBigDecimal(7), rs.getBigDecimal(8), rs.getBoolean(9),
            rs.getObject(10, LocalDateTime.class));
    }

    /* =============================== registro =============================== */

    /** Linea a vender: precio fijado y, si es un producto de stock, salida del Kardex. */
    private record Linea(Integer idProducto, BigDecimal cantidad, BigDecimal precio) {
    }

    /** Datos comunes para crear la venta. montoCredito = importe que queda en cuenta por cobrar. */
    private record Cabecera(Integer idCliente, Integer idCotizacion, String canal, String tipoPago,
                            BigDecimal descuento, BigDecimal total, BigDecimal costoFijo, BigDecimal montoCredito,
                            String observacion, String origen) {
    }

    /** Venta directa: el precio es el vigente de cada producto (RN-07). */
    @Transactional
    public VentaDetalle registrar(VentaSolicitud s, UsuarioAutenticado autor) {
        validarCanal(s.canal());
        if (!PAGOS.contains(s.tipoPago())) {
            throw NegocioException.invalido("Tipo de pago no valido");
        }
        if (s.items() == null || s.items().isEmpty()) {
            throw NegocioException.invalido("Agregue al menos un producto");
        }
        Map<Integer, BigDecimal> cantidades = new LinkedHashMap<>();
        for (ItemSolicitud i : s.items()) {
            if (i.idProducto() == null || i.cantidad() == null || i.cantidad().signum() <= 0) {
                throw NegocioException.invalido("Cada producto necesita una cantidad mayor a cero");
            }
            cantidades.merge(i.idProducto(), i.cantidad(), BigDecimal::add);
        }
        cantidades.forEach(reglasCantidad::verificar);
        List<Linea> lineas = new ArrayList<>();
        BigDecimal subtotal = CERO;
        for (Map.Entry<Integer, BigDecimal> e : cantidades.entrySet()) {
            List<BigDecimal> precio = jdbc.query("""
                SELECT costo_promedio, costo_reposicion, margen_utilidad, precio_venta
                  FROM triguero.producto WHERE id_producto = ? AND activo
                """, (rs, i) -> PrecioService.precioActual(rs.getBigDecimal(1), rs.getBigDecimal(2),
                rs.getBigDecimal(3), rs.getBigDecimal(4)), e.getKey());
            if (precio.isEmpty()) {
                throw NegocioException.invalido("Producto no disponible: " + e.getKey());
            }
            lineas.add(new Linea(e.getKey(), e.getValue(), precio.get(0)));
            subtotal = subtotal.add(precio.get(0).multiply(e.getValue()).setScale(2, RoundingMode.HALF_UP));
        }
        BigDecimal descuento = s.descuento() == null ? CERO : s.descuento().setScale(2, RoundingMode.HALF_UP);
        if (descuento.signum() < 0 || descuento.compareTo(subtotal) >= 0) {
            throw NegocioException.invalido("El descuento debe ser menor al subtotal (Bs " + subtotal + ")");
        }
        BigDecimal total = subtotal.subtract(descuento);
        Integer idCliente = s.idCliente();
        if (idCliente != null) {
            clienteActivo(idCliente);
        }
        BigDecimal credito = "CREDITO".equals(s.tipoPago()) ? total : CERO;
        Integer id = crear(new Cabecera(idCliente, null, s.canal(), s.tipoPago(), descuento, total, CERO, credito,
            TercerosService.vacio(s.observacion()), null), lineas, autor);
        return detalle(id, autor);
    }

    /**
     * Venta de un pedido validado con los precios de su cotizacion. Lo cobrado en
     * adelantos ya esta pagado; si queda saldo, va a credito y exige cliente con credito.
     */
    @Transactional
    public VentaDetalle desdePedido(Integer idPedido, String canal, UsuarioAutenticado autor) {
        validarCanal(canal);
        List<Object[]> r = jdbc.query("""
            SELECT p.estado, p.id_cotizacion, p.id_cliente, p.total, p.saldo, p.nro_pedido, c.tipo
              FROM triguero.pedido p JOIN triguero.cotizacion c ON c.id_cotizacion = p.id_cotizacion
             WHERE p.id_pedido = ? FOR UPDATE OF p
            """, (rs, i) -> new Object[] {rs.getString(1), rs.getInt(2), rs.getInt(3), rs.getBigDecimal(4),
            rs.getBigDecimal(5), rs.getString(6), rs.getString(7)}, idPedido);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Pedido");
        }
        Object[] p = r.get(0);
        if (!"VALIDADO".equals(p[0])) {
            throw NegocioException.conflicto("Solo se venden pedidos validados");
        }
        Integer idCot = (Integer) p[1];
        yaVendida(idCot);
        BigDecimal total = (BigDecimal) p[3];
        BigDecimal saldo = (BigDecimal) p[4];
        String tipoPago = saldo.signum() > 0 ? "CREDITO" : "CONTADO";
        return desdeCotizacionInterna(idCot, (Integer) p[2], (String) p[6], canal, tipoPago, total, saldo,
            "Pedido " + p[5], autor);
    }

    /** Venta de una cotizacion general vigente que no paso por pedido. */
    @Transactional
    public VentaDetalle desdeCotizacion(Integer idCotizacion, String canal, String tipoPago,
                                       UsuarioAutenticado autor) {
        validarCanal(canal);
        if (!PAGOS.contains(tipoPago)) {
            throw NegocioException.invalido("Tipo de pago no valido");
        }
        List<Object[]> r = jdbc.query("""
            SELECT estado, tipo, fecha_validez, id_cliente, total, nro_cotizacion
              FROM triguero.cotizacion WHERE id_cotizacion = ? FOR UPDATE
            """, (rs, i) -> new Object[] {rs.getString(1), rs.getString(2), rs.getObject(3, LocalDate.class),
            rs.getObject(4), rs.getBigDecimal(5), rs.getString(6)}, idCotizacion);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Cotizacion");
        }
        Object[] c = r.get(0);
        if (!"GENERAL".equals(c[1])) {
            throw NegocioException.conflicto("Las cotizaciones de viguetas se venden a traves de un pedido");
        }
        if (!Set.of("PENDIENTE", "ACEPTADA").contains((String) c[0])
            || ((LocalDate) c[2]).isBefore(CotizacionService.hoy())) {
            throw NegocioException.conflicto("La cotizacion no esta vigente");
        }
        Integer enPedido = jdbc.queryForObject("SELECT COUNT(*) FROM triguero.pedido WHERE id_cotizacion = ?",
            Integer.class, idCotizacion);
        if (enPedido != null && enPedido > 0) {
            throw NegocioException.conflicto("La cotizacion tiene un pedido: venda desde el pedido");
        }
        yaVendida(idCotizacion);
        BigDecimal total = (BigDecimal) c[4];
        BigDecimal credito = "CREDITO".equals(tipoPago) ? total : CERO;
        VentaDetalle v = desdeCotizacionInterna(idCotizacion, (Integer) c[3], "GENERAL", canal, tipoPago, total,
            credito, "Cotizacion " + c[5], autor);
        jdbc.update("UPDATE triguero.cotizacion SET estado = 'CONVERTIDA' WHERE id_cotizacion = ?", idCotizacion);
        return v;
    }

    private VentaDetalle desdeCotizacionInterna(Integer idCot, Integer idCliente, String tipo, String canal,
                                               String tipoPago, BigDecimal total, BigDecimal credito, String origen,
                                               UsuarioAutenticado autor) {
        if (idCliente != null) {
            clienteActivo(idCliente);
        }
        BigDecimal transporte = jdbc.queryForObject(
            "SELECT costo_transporte FROM triguero.cotizacion WHERE id_cotizacion = ?", BigDecimal.class, idCot);
        List<Linea> lineas = new ArrayList<>();
        BigDecimal costoFijo;
        BigDecimal bruto;
        if ("VIGUETAS".equals(tipo)) {
            // Prefabricados: no son de stock; el costo es el total menos la ganancia estimada.
            BigDecimal ganancia = jdbc.queryForObject(
                "SELECT ganancia_estimada FROM triguero.cotizacion_vigueta WHERE id_cotizacion = ?",
                BigDecimal.class, idCot);
            costoFijo = total.subtract(ganancia == null ? CERO : ganancia).max(CERO);
            transporte = CERO;
            bruto = total;
        } else {
            lineas.addAll(jdbc.query("""
                SELECT id_producto, SUM(cantidad), MAX(precio_unitario)
                  FROM triguero.detalle_cotizacion WHERE id_cotizacion = ?
                 GROUP BY id_producto ORDER BY MIN(id_detalle_cotizacion)
                """, (rs, i) -> new Linea(rs.getInt(1), rs.getBigDecimal(2), rs.getBigDecimal(3)), idCot));
            if (lineas.isEmpty()) {
                throw NegocioException.conflicto("La cotizacion no tiene productos");
            }
            // El transporte se cobra al cliente y se paga al transportista: suma al costo.
            costoFijo = transporte;
            bruto = jdbc.queryForObject("SELECT COALESCE(SUM(subtotal), 0) FROM triguero.detalle_cotizacion"
                + " WHERE id_cotizacion = ?", BigDecimal.class, idCot).add(transporte);
        }
        BigDecimal descuento = bruto.subtract(total).max(CERO).setScale(2, RoundingMode.HALF_UP);
        Integer id = crear(new Cabecera(idCliente, idCot, canal, tipoPago, descuento, total, costoFijo, credito,
            null, origen), lineas, autor);
        return detalle(id, autor);
    }

    private Integer crear(Cabecera c, List<Linea> lineas, UsuarioAutenticado autor) {
        if (c.montoCredito().signum() > 0) {
            validarCredito(c.idCliente(), c.montoCredito());
        }
        LocalDateTime ahora = CotizacionService.ahora();
        Long n = jdbc.queryForObject("SELECT nextval('triguero.seq_nro_venta')", Long.class);
        String nro = String.format("VEN-%d-%06d", ahora.getYear(), n);
        Integer id = jdbc.queryForObject("""
            INSERT INTO triguero.venta (id_cliente, id_usuario, id_cotizacion, nro_venta, fecha, canal, tipo_pago,
                                        descuento, total, costo_total, utilidad, observacion)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?) RETURNING id_venta
            """, Integer.class, c.idCliente(), autor.id(), c.idCotizacion(), nro, ahora, c.canal(), c.tipoPago(),
            c.descuento(), c.total(), c.total(), c.observacion());
        BigDecimal costo = c.costoFijo();
        for (Linea l : lineas) {
            BigDecimal cpp = salida(l.idProducto(), autor.id(), l.cantidad(), "VENTA", id, "Venta " + nro);
            BigDecimal sub = l.precio().multiply(l.cantidad()).setScale(2, RoundingMode.HALF_UP);
            jdbc.update("""
                INSERT INTO triguero.detalle_venta (id_venta, id_producto, cantidad, precio_unitario, costo_unitario,
                                                    subtotal) VALUES (?, ?, ?, ?, ?, ?)
                """, id, l.idProducto(), l.cantidad(), l.precio(), cpp, sub);
            costo = costo.add(cpp.multiply(l.cantidad()));
        }
        costo = costo.setScale(2, RoundingMode.HALF_UP);
        jdbc.update("UPDATE triguero.venta SET costo_total = ?, utilidad = total - ? WHERE id_venta = ?",
            costo, costo, id);
        if (c.montoCredito().signum() > 0) {
            Short dias = jdbc.queryForObject("SELECT dias_credito FROM triguero.cliente WHERE id_cliente = ?",
                Short.class, c.idCliente());
            LocalDate hoy = ahora.toLocalDate();
            jdbc.update("""
                INSERT INTO triguero.cuenta_cobrar (id_venta, id_cliente, monto_total, saldo, fecha_emision,
                                                    fecha_vencimiento) VALUES (?, ?, ?, ?, ?, ?)
                """, id, c.idCliente(), c.montoCredito(), c.montoCredito(), hoy, hoy.plusDays(dias == null ? 0 : dias));
        }
        Map<String, Object> det = new LinkedHashMap<>();
        det.put("venta", nro);
        det.put("total", c.total());
        det.put("tipoPago", c.tipoPago());
        det.put("canal", c.canal());
        if (c.origen() != null) {
            det.put("origen", c.origen());
        }
        if (c.montoCredito().signum() > 0) {
            det.put("credito", c.montoCredito());
        }
        bitacora.registrar(autor.id(), "CREAR", "venta", id.longValue(), det);
        return id;
    }

    /** Anula la venta (RN-16): devuelve el stock y quita la cuenta por cobrar si no tiene abonos. */
    @Transactional
    public VentaDetalle anular(Integer id, String motivo, UsuarioAutenticado autor) {
        if (motivo == null || motivo.isBlank()) {
            throw NegocioException.invalido("Indique el motivo de la anulacion");
        }
        List<Object[]> r = jdbc.query("SELECT estado, nro_venta, id_cotizacion FROM triguero.venta"
            + " WHERE id_venta = ? FOR UPDATE", (rs, i) -> new Object[] {rs.getString(1), rs.getString(2),
            rs.getObject(3)}, id);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Venta");
        }
        Object[] v = r.get(0);
        if ("ANULADA".equals(v[0])) {
            throw NegocioException.conflicto("La venta ya esta anulada");
        }
        Integer pagos = jdbc.queryForObject("""
            SELECT COUNT(*) FROM triguero.pago_cliente pc JOIN triguero.cuenta_cobrar cc
                ON cc.id_cuenta_cobrar = pc.id_cuenta_cobrar WHERE cc.id_venta = ?
            """, Integer.class, id);
        if (pagos != null && pagos > 0) {
            throw NegocioException.conflicto("La venta tiene abonos registrados en cuentas por cobrar");
        }
        String texto = "Anulacion " + v[1] + ": " + motivo.trim();
        for (Object[] l : jdbc.query("SELECT id_producto, cantidad, costo_unitario FROM triguero.detalle_venta"
            + " WHERE id_venta = ?", (rs, i) -> new Object[] {rs.getInt(1), rs.getBigDecimal(2), rs.getBigDecimal(3)},
            id)) {
            jdbc.queryForObject("SELECT id_movimiento FROM triguero.fn_registrar_entrada(?, ?, ?, ?,"
                + " 'DEVOLUCION_CLIENTE', ?, ?)", Long.class, l[0], autor.id(), l[1], l[2], id,
                texto.length() > 200 ? texto.substring(0, 200) : texto);
        }
        jdbc.update("DELETE FROM triguero.cuenta_cobrar WHERE id_venta = ?", id);
        String obs = "ANULADA: " + motivo.trim();
        // Libera la cotizacion para poder volver a venderla; el numero queda en la bitacora.
        jdbc.update("UPDATE triguero.venta SET estado = 'ANULADA', id_cotizacion = NULL, observacion = ?"
            + " WHERE id_venta = ?", obs.length() > 200 ? obs.substring(0, 200) : obs, id);
        if (v[2] != null) {
            jdbc.update("UPDATE triguero.cotizacion SET estado = 'ACEPTADA' WHERE id_cotizacion = ?"
                + " AND estado = 'CONVERTIDA'", v[2]);
        }
        Map<String, Object> det = new LinkedHashMap<>();
        det.put("venta", v[1]);
        det.put("motivo", motivo.trim());
        if (v[2] != null) {
            det.put("idCotizacion", v[2]);
        }
        bitacora.registrar(autor.id(), "ANULAR", "venta", id.longValue(), det);
        return detalle(id, autor);
    }

    /* =============================== apoyo =============================== */

    /** Salida del Kardex; devuelve el costo promedio aplicado. Traduce el error de stock insuficiente. */
    BigDecimal salida(Integer idProducto, Integer idUsuario, BigDecimal cantidad, String origen, Integer idDoc,
                      String motivo) {
        try {
            return jdbc.queryForObject("SELECT costo_unitario FROM triguero.fn_registrar_salida(?, ?, ?, ?, ?, ?)",
                BigDecimal.class, idProducto, idUsuario, cantidad, origen, idDoc, motivo);
        } catch (DataAccessException e) {
            throw traducir(e);
        }
    }

    static RuntimeException traducir(DataAccessException e) {
        Throwable t = e.getMostSpecificCause();
        String m = t == null ? null : t.getMessage();
        if (m != null && m.contains("Stock insuficiente")) {
            String limpio = m.replaceFirst("(?s)^ERROR:\\s*", "").replaceFirst("(?s)\\s*(Where|Dónde|Donde):.*$", "");
            return NegocioException.conflicto(limpio.trim());
        }
        return e;
    }

    private void validarCanal(String canal) {
        if (!CANALES.contains(canal)) {
            throw NegocioException.invalido("Canal no valido");
        }
    }

    private void clienteActivo(Integer idCliente) {
        Boolean activo = jdbc.query("SELECT activo FROM triguero.cliente WHERE id_cliente = ?",
            rs -> rs.next() ? rs.getBoolean(1) : null, idCliente);
        if (activo == null) {
            throw NegocioException.noEncontrado("Cliente");
        }
        if (!activo) {
            throw NegocioException.conflicto("El cliente esta inactivo");
        }
    }

    private void yaVendida(Integer idCotizacion) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM triguero.venta WHERE id_cotizacion = ?",
            Integer.class, idCotizacion);
        if (n != null && n > 0) {
            throw NegocioException.conflicto("Ya existe una venta para este documento");
        }
    }

    /** RN-10: credito solo a clientes fijos con credito habilitado y dentro del limite. */
    private void validarCredito(Integer idCliente, BigDecimal monto) {
        if (idCliente == null) {
            throw NegocioException.invalido("La venta a credito requiere un cliente");
        }
        List<Object[]> r = jdbc.query("""
            SELECT tipo_cliente, credito_habilitado, COALESCE(limite_credito, 0), nombre
              FROM triguero.cliente WHERE id_cliente = ? FOR UPDATE
            """, (rs, i) -> new Object[] {rs.getString(1), rs.getBoolean(2), rs.getBigDecimal(3), rs.getString(4)},
            idCliente);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Cliente");
        }
        Object[] c = r.get(0);
        if (!"FIJO".equals(c[0]) || !(Boolean) c[1]) {
            throw NegocioException.conflicto(c[3] + " no tiene credito habilitado: la venta debe ser al contado"
                + " (o registre antes el pago del saldo)");
        }
        BigDecimal limite = (BigDecimal) c[2];
        if (limite.signum() > 0) {
            BigDecimal deuda = jdbc.queryForObject("SELECT COALESCE(SUM(saldo), 0) FROM triguero.cuenta_cobrar"
                + " WHERE id_cliente = ? AND saldo > 0", BigDecimal.class, idCliente);
            if (deuda.add(monto).compareTo(limite) > 0) {
                throw NegocioException.conflicto("Supera el limite de credito de " + c[3] + ": limite Bs " + limite
                    + ", deuda actual Bs " + deuda + ", nueva venta Bs " + monto);
            }
        }
        Integer vencidas = jdbc.queryForObject("""
            SELECT COUNT(*) FROM triguero.cuenta_cobrar
             WHERE id_cliente = ? AND saldo > 0 AND fecha_vencimiento < ?
            """, Integer.class, idCliente, CotizacionService.hoy());
        if (vencidas != null && vencidas > 0) {
            throw NegocioException.conflicto(c[3] + " tiene cuentas vencidas: regularice antes de vender a credito");
        }
    }
}
