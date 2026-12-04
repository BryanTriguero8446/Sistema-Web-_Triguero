package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.dto.CotizacionDtos.Pagina;
import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/**
 * Compras a fabricas e importadoras. Las compras en dolares usan el tipo de cambio
 * oficial vigente a la fecha y lo congelan (RN-04, RN-05). El transporte y otros
 * costos se prorratean por valor en el costo unitario. Al recibir la mercaderia
 * se registra la entrada COMPRA en el Kardex, que recalcula el costo promedio.
 * Las compras a credito generan la cuenta por pagar.
 */
@Service
public class CompraService {

    private static final BigDecimal CERO = BigDecimal.ZERO.setScale(2);
    private static final Set<String> CONDICIONES = Set.of("ANTICIPADO", "CONTADO", "CREDITO");
    private static final Set<String> ESTADOS = Set.of("PENDIENTE", "RECIBIDA", "ANULADA");

    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;
    private final VentaService ventas;

    /** Tope de coherencia para precios unitarios, fletes y otros costos de una compra (Bs o USD). */
    static final BigDecimal PRECIO_MAXIMO = new BigDecimal("9999999");

    private final ReglasCantidad reglasCantidad;

    public CompraService(JdbcTemplate jdbc, BitacoraService bitacora, VentaService ventas,
                         ReglasCantidad reglasCantidad) {
        this.jdbc = jdbc;
        this.bitacora = bitacora;
        this.ventas = ventas;
        this.reglasCantidad = reglasCantidad;
    }

    public record ItemCompra(Integer idProducto, BigDecimal cantidad, BigDecimal precioUnitario) {
    }

    public record CompraSolicitud(Integer idProveedor, String nroDocumento, LocalDate fechaCompra, String moneda,
                                  String condicionPago, LocalDate fechaVencimiento, BigDecimal costoTransporte,
                                  BigDecimal otrosCostos, boolean recibida, String observacion,
                                  List<ItemCompra> items) {
    }

    public record CompraFila(Integer id, String nro, String nroDocumento, Integer idProveedor, String proveedor,
                             LocalDate fechaCompra, LocalDate fechaRecepcion, String moneda, BigDecimal tc,
                             BigDecimal totalBs, String condicionPago, String estado, BigDecimal saldoPagar,
                             String usuario) {
    }

    public record LineaCompra(Integer idProducto, String codigo, String producto, String unidad, BigDecimal cantidad,
                              BigDecimal precioOrigen, BigDecimal costoAdicional, BigDecimal costoUnitarioBs,
                              BigDecimal subtotalBs) {
    }

    public record CompraDetalle(CompraFila compra, BigDecimal subtotalOrigen, BigDecimal costoTransporte,
                                BigDecimal otrosCostos, String observacion, List<LineaCompra> lineas,
                                Integer idCuentaPagar, LocalDate vencimiento) {
    }

    public record ResumenCompras(int cantidad, BigDecimal total, BigDecimal pendientesRecibir, BigDecimal credito) {
    }

    public record ListadoCompras(Pagina<CompraFila> pagina, ResumenCompras resumen) {
    }

    public record TipoCambioVigente(Integer id, LocalDate fecha, BigDecimal valor) {
    }

    private static final String DESDE = """
          FROM triguero.compra c
          JOIN triguero.proveedor pr ON pr.id_proveedor = c.id_proveedor
          LEFT JOIN triguero.usuario u ON u.id_usuario = c.id_usuario
          LEFT JOIN triguero.cuenta_pagar cp ON cp.id_compra = c.id_compra
        """;
    private static final String SELECT = """
        SELECT c.id_compra, c.nro_compra, c.nro_documento, pr.id_proveedor, pr.razon_social, c.fecha_compra,
               c.fecha_recepcion, c.moneda, c.tc_aplicado, c.total_bs, c.condicion_pago, c.estado, cp.saldo,
               u.nombre_completo
        """ + DESDE;

    private static CompraFila fila(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new CompraFila(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getString(5),
            rs.getObject(6, LocalDate.class), rs.getObject(7, LocalDate.class), rs.getString(8), rs.getBigDecimal(9),
            rs.getBigDecimal(10), rs.getString(11), rs.getString(12), rs.getBigDecimal(13), rs.getString(14));
    }

    @Transactional(readOnly = true)
    public ListadoCompras listar(LocalDate desde, LocalDate hasta, String estado, String q, int pagina, int tamanio) {
        LocalDate h = hasta == null ? CotizacionService.hoy() : hasta;
        LocalDate d = desde == null ? h.withDayOfMonth(1) : desde;
        StringBuilder where = new StringBuilder(" WHERE c.fecha_compra BETWEEN ? AND ?");
        List<Object> args = new ArrayList<>(List.of(d, h));
        if (estado != null && !estado.isBlank()) {
            if (!ESTADOS.contains(estado)) {
                throw NegocioException.invalido("Estado no valido: " + estado);
            }
            where.append(" AND c.estado = ?");
            args.add(estado);
        }
        if (q != null && !q.isBlank()) {
            where.append(" AND lower(COALESCE(c.nro_compra, '') || ' ' || COALESCE(c.nro_documento, '') || ' '"
                + " || pr.razon_social) LIKE ?");
            args.add("%" + q.trim().toLowerCase() + "%");
        }
        Object[] a = args.toArray();
        ResumenCompras r = jdbc.queryForObject("""
            SELECT COUNT(*) FILTER (WHERE c.estado <> 'ANULADA')::int,
                   COALESCE(SUM(c.total_bs) FILTER (WHERE c.estado <> 'ANULADA'), 0),
                   COALESCE(SUM(c.total_bs) FILTER (WHERE c.estado = 'PENDIENTE'), 0),
                   COALESCE(SUM(c.total_bs) FILTER (WHERE c.estado <> 'ANULADA' AND c.condicion_pago = 'CREDITO'), 0)
            """ + DESDE + where, (rs, i) -> new ResumenCompras(rs.getInt(1), rs.getBigDecimal(2),
            rs.getBigDecimal(3), rs.getBigDecimal(4)), a);
        Long total = jdbc.queryForObject("SELECT COUNT(*)" + DESDE + where, Long.class, a);
        int tam = Math.max(1, Math.min(tamanio, 100));
        int pag = Math.max(0, pagina);
        args.add(tam);
        args.add(pag * tam);
        List<CompraFila> filas = jdbc.query(SELECT + where
            + " ORDER BY CASE c.estado WHEN 'PENDIENTE' THEN 0 ELSE 1 END, c.fecha_compra DESC, c.id_compra DESC"
            + " LIMIT ? OFFSET ?", (rs, i) -> fila(rs), args.toArray());
        return new ListadoCompras(new Pagina<>(filas, total == null ? 0 : total, pag, tam), r);
    }

    @Transactional(readOnly = true)
    public CompraDetalle detalle(Integer id) {
        List<CompraFila> f = jdbc.query(SELECT + " WHERE c.id_compra = ?", (rs, i) -> fila(rs), id);
        if (f.isEmpty()) {
            throw NegocioException.noEncontrado("Compra");
        }
        Object[] e = jdbc.queryForObject("""
            SELECT c.subtotal_origen, c.costo_transporte, c.otros_costos, c.observacion, cp.id_cuenta_pagar,
                   cp.fecha_vencimiento
              FROM triguero.compra c LEFT JOIN triguero.cuenta_pagar cp ON cp.id_compra = c.id_compra
             WHERE c.id_compra = ?
            """, (rs, i) -> new Object[] {rs.getBigDecimal(1), rs.getBigDecimal(2), rs.getBigDecimal(3),
            rs.getString(4), rs.getObject(5), rs.getObject(6, LocalDate.class)}, id);
        List<LineaCompra> lineas = jdbc.query("""
            SELECT p.id_producto, p.codigo, p.nombre, um.abreviatura, d.cantidad, d.precio_unitario_origen,
                   d.costo_adicional_unit, d.costo_unitario_bs, d.subtotal_bs
              FROM triguero.detalle_compra d
              JOIN triguero.producto p ON p.id_producto = d.id_producto
              JOIN triguero.unidad_medida um ON um.id_unidad = p.id_unidad
             WHERE d.id_compra = ? ORDER BY d.id_detalle_compra
            """, (rs, i) -> new LineaCompra(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getBigDecimal(5), rs.getBigDecimal(6), rs.getBigDecimal(7), rs.getBigDecimal(8), rs.getBigDecimal(9)),
            id);
        return new CompraDetalle(f.get(0), (BigDecimal) e[0], (BigDecimal) e[1], (BigDecimal) e[2], (String) e[3],
            lineas, (Integer) e[4], (LocalDate) e[5]);
    }

    /** Tipo de cambio oficial vigente a una fecha (el ultimo registrado hasta ese dia). */
    @Transactional(readOnly = true)
    public TipoCambioVigente tipoCambio(LocalDate fecha) {
        List<TipoCambioVigente> r = jdbc.query("""
            SELECT id_tipo_cambio, fecha, valor_venta FROM triguero.tipo_cambio
             WHERE tipo = 'OFICIAL' AND fecha <= ? ORDER BY fecha DESC LIMIT 1
            """, (rs, i) -> new TipoCambioVigente(rs.getInt(1), rs.getObject(2, LocalDate.class),
            rs.getBigDecimal(3)), fecha == null ? CotizacionService.hoy() : fecha);
        if (r.isEmpty()) {
            throw NegocioException.conflicto("No hay tipo de cambio oficial registrado: registrelo en Tipo de cambio");
        }
        return r.get(0);
    }

    @Transactional
    public CompraDetalle registrar(CompraSolicitud s, UsuarioAutenticado autor) {
        if (!CONDICIONES.contains(s.condicionPago())) {
            throw NegocioException.invalido("Condicion de pago no valida");
        }
        if (!"BOB".equals(s.moneda()) && !"USD".equals(s.moneda())) {
            throw NegocioException.invalido("Moneda no valida");
        }
        LocalDate hoy = CotizacionService.hoy();
        LocalDate fecha = s.fechaCompra() == null ? hoy : s.fechaCompra();
        if (fecha.isAfter(hoy)) {
            throw NegocioException.invalido("La fecha de compra no puede ser futura");
        }
        if (s.items() == null || s.items().isEmpty()) {
            throw NegocioException.invalido("Agregue al menos un producto");
        }
        Boolean prov = jdbc.query("SELECT activo FROM triguero.proveedor WHERE id_proveedor = ?",
            rs -> rs.next() ? rs.getBoolean(1) : null, s.idProveedor());
        if (prov == null) {
            throw NegocioException.noEncontrado("Proveedor");
        }
        if (!prov) {
            throw NegocioException.conflicto("El proveedor esta inactivo");
        }
        if ("CREDITO".equals(s.condicionPago())
            && (s.fechaVencimiento() == null || s.fechaVencimiento().isBefore(fecha))) {
            throw NegocioException.invalido("Indique la fecha de vencimiento del credito (posterior a la compra)");
        }
        Map<Integer, ItemCompra> items = new LinkedHashMap<>();
        for (ItemCompra i : s.items()) {
            if (i.idProducto() == null || i.cantidad() == null || i.cantidad().signum() <= 0
                || i.precioUnitario() == null || i.precioUnitario().signum() < 0) {
                throw NegocioException.invalido("Cada producto necesita cantidad mayor a cero y precio valido");
            }
            if (items.putIfAbsent(i.idProducto(), i) != null) {
                throw NegocioException.invalido("Un producto aparece dos veces en la compra");
            }
            Integer existe = jdbc.queryForObject("SELECT COUNT(*) FROM triguero.producto WHERE id_producto = ?"
                + " AND activo", Integer.class, i.idProducto());
            if (existe == null || existe == 0) {
                throw NegocioException.invalido("Producto no disponible: " + i.idProducto());
            }
            reglasCantidad.verificar(i.idProducto(), i.cantidad());
            if (i.precioUnitario().compareTo(PRECIO_MAXIMO) > 0 || i.precioUnitario().stripTrailingZeros().scale() > 4) {
                throw NegocioException.invalido("Precio unitario no valido (maximo " + PRECIO_MAXIMO + ", hasta 4 decimales)");
            }
        }
        Integer idTc = null;
        BigDecimal tc = BigDecimal.ONE;
        if ("USD".equals(s.moneda())) {
            TipoCambioVigente v = tipoCambio(fecha);
            idTc = v.id();
            tc = v.valor();
        }
        BigDecimal transporte = nz(s.costoTransporte());
        if (transporte.compareTo(PRECIO_MAXIMO) > 0 || nz(s.otrosCostos()).compareTo(PRECIO_MAXIMO) > 0) {
            throw NegocioException.invalido("El flete y los otros costos no pueden superar " + PRECIO_MAXIMO);
        }
        BigDecimal otros = nz(s.otrosCostos());
        BigDecimal adicional = transporte.add(otros);
        BigDecimal subOrigen = CERO;
        for (ItemCompra i : items.values()) {
            subOrigen = subOrigen.add(i.cantidad().multiply(i.precioUnitario()));
        }
        subOrigen = subOrigen.setScale(2, RoundingMode.HALF_UP);
        BigDecimal subBs = subOrigen.multiply(tc);
        // Prorrateo por valor; si la compra no tiene valor (todo a 0), por cantidad.
        BigDecimal base = subBs.signum() > 0 ? subBs
            : items.values().stream().map(ItemCompra::cantidad).reduce(BigDecimal.ZERO, BigDecimal::add);

        LocalDate recepcion = s.recibida() ? fecha : null;
        Long n = jdbc.queryForObject("SELECT nextval('triguero.seq_nro_compra')", Long.class);
        String nro = String.format("CMP-%d-%06d", fecha.getYear(), n);
        Integer id = jdbc.queryForObject("""
            INSERT INTO triguero.compra (id_proveedor, id_usuario, id_tipo_cambio, nro_documento, fecha_compra,
                                         fecha_recepcion, moneda, tc_aplicado, subtotal_origen, costo_transporte,
                                         otros_costos, total_bs, condicion_pago, estado, nro_compra, observacion)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'PENDIENTE', ?, ?) RETURNING id_compra
            """, Integer.class, s.idProveedor(), autor.id(), idTc, TercerosService.vacio(s.nroDocumento()), fecha,
            null, s.moneda(), tc, subOrigen, transporte, otros, s.condicionPago(), nro,
            TercerosService.vacio(s.observacion()));
        BigDecimal total = CERO;
        for (ItemCompra i : items.values()) {
            BigDecimal valorBs = i.cantidad().multiply(i.precioUnitario()).multiply(tc);
            BigDecimal peso = subBs.signum() > 0 ? valorBs : i.cantidad();
            BigDecimal adicUnit = base.signum() > 0
                ? adicional.multiply(peso).divide(base, 8, RoundingMode.HALF_UP)
                    .divide(i.cantidad(), 4, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;
            BigDecimal unitBs = i.precioUnitario().multiply(tc).setScale(4, RoundingMode.HALF_UP).add(adicUnit);
            BigDecimal sub = unitBs.multiply(i.cantidad()).setScale(2, RoundingMode.HALF_UP);
            total = total.add(sub);
            jdbc.update("""
                INSERT INTO triguero.detalle_compra (id_compra, id_producto, cantidad, precio_unitario_origen,
                                                     costo_adicional_unit, costo_unitario_bs, subtotal_bs)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """, id, i.idProducto(), i.cantidad(), i.precioUnitario(), adicUnit, unitBs, sub);
        }
        jdbc.update("UPDATE triguero.compra SET total_bs = ? WHERE id_compra = ?", total, id);
        if ("CREDITO".equals(s.condicionPago()) && total.signum() > 0) {
            jdbc.update("""
                INSERT INTO triguero.cuenta_pagar (id_compra, id_proveedor, monto_total, saldo, fecha_vencimiento)
                VALUES (?, ?, ?, ?, ?)
                """, id, s.idProveedor(), total, total, s.fechaVencimiento());
        }
        Map<String, Object> det = new LinkedHashMap<>();
        det.put("compra", nro);
        det.put("moneda", s.moneda());
        det.put("tc", tc);
        det.put("totalBs", total);
        det.put("condicion", s.condicionPago());
        bitacora.registrar(autor.id(), "CREAR", "compra", id.longValue(), det);
        if (recepcion != null) {
            recibir(id, recepcion, autor);
        }
        return detalle(id);
    }

    /** Recepcion de la mercaderia: entrada COMPRA en el Kardex y costo de reposicion actualizado. */
    @Transactional
    public CompraDetalle recibir(Integer id, LocalDate fecha, UsuarioAutenticado autor) {
        Object[] c = bloquear(id);
        if (!"PENDIENTE".equals(c[0])) {
            throw NegocioException.conflicto("Solo se reciben compras pendientes");
        }
        LocalDate f = fecha == null ? CotizacionService.hoy() : fecha;
        if (f.isBefore((LocalDate) c[2]) || f.isAfter(CotizacionService.hoy())) {
            throw NegocioException.invalido("La fecha de recepcion debe estar entre la compra y hoy");
        }
        for (Object[] l : jdbc.query("""
            SELECT d.id_producto, d.cantidad, d.costo_unitario_bs, p.costo_promedio, p.precio_venta
              FROM triguero.detalle_compra d JOIN triguero.producto p ON p.id_producto = d.id_producto
             WHERE d.id_compra = ? ORDER BY d.id_detalle_compra
            """, (rs, i) -> new Object[] {rs.getInt(1), rs.getBigDecimal(2), rs.getBigDecimal(3), rs.getBigDecimal(4),
            rs.getBigDecimal(5)}, id)) {
            BigDecimal nuevoCpp = jdbc.queryForObject("SELECT costo_promedio FROM triguero.fn_registrar_entrada("
                + "?, ?, ?, ?, 'COMPRA', ?, ?)", BigDecimal.class, l[0], autor.id(), l[1], l[2], id, "Compra " + c[1]);
            jdbc.update("UPDATE triguero.producto SET costo_reposicion = ? WHERE id_producto = ?", l[2], l[0]);
            jdbc.update("""
                INSERT INTO triguero.historial_precio (id_producto, id_usuario, id_tipo_cambio, costo_anterior,
                                                       costo_nuevo, precio_anterior, precio_nuevo, motivo)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'COMPRA')
                """, l[0], autor.id(), c[3], l[3], nuevoCpp, l[4], l[4]);
        }
        jdbc.update("UPDATE triguero.compra SET estado = 'RECIBIDA', fecha_recepcion = ? WHERE id_compra = ?", f, id);
        bitacora.registrar(autor.id(), "MODIFICAR", "compra", id.longValue(),
            Map.of("compra", c[1], "accion", "RECIBIR", "fecha", f.toString()));
        return detalle(id);
    }

    /** Anula la compra; si ya se recibio, devuelve la mercaderia al proveedor (salida del Kardex). */
    @Transactional
    public CompraDetalle anular(Integer id, String motivo, UsuarioAutenticado autor) {
        if (motivo == null || motivo.isBlank()) {
            throw NegocioException.invalido("Indique el motivo de la anulacion");
        }
        Object[] c = bloquear(id);
        if ("ANULADA".equals(c[0])) {
            throw NegocioException.conflicto("La compra ya esta anulada");
        }
        Integer pagos = jdbc.queryForObject("""
            SELECT COUNT(*) FROM triguero.pago_proveedor pp JOIN triguero.cuenta_pagar cp
                ON cp.id_cuenta_pagar = pp.id_cuenta_pagar WHERE cp.id_compra = ?
            """, Integer.class, id);
        if (pagos != null && pagos > 0) {
            throw NegocioException.conflicto("La compra tiene pagos registrados al proveedor");
        }
        String texto = ("Anulacion " + c[1] + ": " + motivo.trim());
        texto = texto.length() > 200 ? texto.substring(0, 200) : texto;
        if ("RECIBIDA".equals(c[0])) {
            for (Object[] l : jdbc.query("SELECT id_producto, cantidad FROM triguero.detalle_compra WHERE id_compra = ?",
                (rs, i) -> new Object[] {rs.getInt(1), rs.getBigDecimal(2)}, id)) {
                ventas.salida((Integer) l[0], autor.id(), (BigDecimal) l[1], "DEVOLUCION_PROVEEDOR", id, texto);
            }
        }
        jdbc.update("DELETE FROM triguero.cuenta_pagar WHERE id_compra = ?", id);
        String obs = "ANULADA: " + motivo.trim();
        jdbc.update("UPDATE triguero.compra SET estado = 'ANULADA', observacion = ? WHERE id_compra = ?",
            obs.length() > 200 ? obs.substring(0, 200) : obs, id);
        bitacora.registrar(autor.id(), "ANULAR", "compra", id.longValue(),
            Map.of("compra", c[1], "motivo", motivo.trim(), "estadoAnterior", c[0]));
        return detalle(id);
    }

    private Object[] bloquear(Integer id) {
        List<Object[]> r = jdbc.query("SELECT estado, nro_compra, fecha_compra, id_tipo_cambio FROM triguero.compra"
            + " WHERE id_compra = ? FOR UPDATE", (rs, i) -> new Object[] {rs.getString(1), rs.getString(2),
            rs.getObject(3, LocalDate.class), rs.getObject(4)}, id);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Compra");
        }
        return r.get(0);
    }

    private static BigDecimal nz(BigDecimal v) {
        return v == null ? CERO : v.setScale(2, RoundingMode.HALF_UP);
    }
}
