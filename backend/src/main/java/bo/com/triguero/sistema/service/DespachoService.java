package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.Roles;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/**
 * Despachos de pedidos validados: PROGRAMADO -> EN_RUTA -> ENTREGADO, o CANCELADO.
 * Un pedido tiene a lo sumo un despacho activo (programado o en ruta) y, una vez
 * entregado, no se vuelve a despachar.
 */
@Service
public class DespachoService {

    private static final Set<String> ESTADOS = Set.of("PROGRAMADO", "EN_RUTA", "ENTREGADO", "CANCELADO");
    private static final Map<String, Set<String>> TRANSICIONES = Map.of(
        "PROGRAMADO", Set.of("EN_RUTA", "ENTREGADO", "CANCELADO"),
        "EN_RUTA", Set.of("ENTREGADO", "CANCELADO"));

    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;

    public DespachoService(JdbcTemplate jdbc, BitacoraService bitacora) {
        this.jdbc = jdbc;
        this.bitacora = bitacora;
    }

    public record DespachoFila(Integer id, Integer idPedido, String nroPedido, String cliente, String telefono,
                               LocalDate fechaProgramada, LocalDateTime fechaEntrega, String destino, String vehiculo,
                               String estado, String observacion, String responsable, BigDecimal totalPedido,
                               BigDecimal saldoPedido, boolean atrasado) {
    }

    public record PedidoPorDespachar(Integer idPedido, String nroPedido, String cliente, String destinoHabitual,
                                     BigDecimal total, BigDecimal saldo, LocalDateTime fechaValidacion) {
    }

    private static final String SELECT = """
        SELECT d.id_despacho, p.id_pedido, p.nro_pedido, cl.nombre, cl.telefono, d.fecha_programada, d.fecha_entrega,
               d.destino, d.vehiculo, d.estado, d.observacion, u.nombre_completo, p.total, p.saldo,
               (d.estado IN ('PROGRAMADO', 'EN_RUTA') AND d.fecha_programada < ?)
          FROM triguero.despacho d
          JOIN triguero.pedido p ON p.id_pedido = d.id_pedido
          JOIN triguero.cliente cl ON cl.id_cliente = p.id_cliente
          LEFT JOIN triguero.usuario u ON u.id_usuario = d.id_usuario
        """;

    private static DespachoFila fila(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new DespachoFila(rs.getInt(1), rs.getInt(2), rs.getString(3), rs.getString(4), rs.getString(5),
            rs.getObject(6, LocalDate.class), rs.getObject(7, LocalDateTime.class), rs.getString(8), rs.getString(9),
            rs.getString(10), rs.getString(11), rs.getString(12), rs.getBigDecimal(13), rs.getBigDecimal(14),
            rs.getBoolean(15));
    }

    /** filtro: PENDIENTES (programados y en ruta), un estado puntual o vacio (todos). */
    @Transactional(readOnly = true)
    public List<DespachoFila> listar(String filtro, String q) {
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> args = new ArrayList<>(List.of(CotizacionService.hoy()));
        if ("PENDIENTES".equals(filtro)) {
            where.append(" AND d.estado IN ('PROGRAMADO', 'EN_RUTA')");
        } else if (filtro != null && !filtro.isBlank()) {
            if (!ESTADOS.contains(filtro)) {
                throw NegocioException.invalido("Estado no valido: " + filtro);
            }
            where.append(" AND d.estado = ?");
            args.add(filtro);
        }
        if (q != null && !q.isBlank()) {
            where.append(" AND lower(p.nro_pedido || ' ' || cl.nombre || ' ' || d.destino) LIKE ?");
            args.add("%" + q.trim().toLowerCase() + "%");
        }
        return jdbc.query(SELECT + where + """
             ORDER BY CASE d.estado WHEN 'EN_RUTA' THEN 0 WHEN 'PROGRAMADO' THEN 1 ELSE 2 END,
                      CASE WHEN d.estado IN ('PROGRAMADO', 'EN_RUTA') THEN d.fecha_programada END,
                      d.fecha_programada DESC, d.id_despacho DESC
             LIMIT 200
            """, (rs, i) -> fila(rs), args.toArray());
    }

    /** Pedidos validados sin despacho activo ni entregado. */
    @Transactional(readOnly = true)
    public List<PedidoPorDespachar> porDespachar() {
        return jdbc.query("""
            SELECT p.id_pedido, p.nro_pedido, cl.nombre, cl.destino_habitual, p.total, p.saldo, p.fecha_validacion
              FROM triguero.pedido p JOIN triguero.cliente cl ON cl.id_cliente = p.id_cliente
             WHERE p.estado = 'VALIDADO'
               AND NOT EXISTS (SELECT 1 FROM triguero.despacho d WHERE d.id_pedido = p.id_pedido
                                  AND d.estado IN ('PROGRAMADO', 'EN_RUTA', 'ENTREGADO'))
             ORDER BY p.fecha_validacion
            """, (rs, i) -> new PedidoPorDespachar(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getBigDecimal(5), rs.getBigDecimal(6), rs.getObject(7, LocalDateTime.class)));
    }

    /* ---------- detalle para almacen: cantidades y cliente, sin precios ---------- */

    public record ClienteDespacho(String nombre, String ciNit, String telefono, String direccion,
                                  String destinoHabitual) {
    }

    public record ItemDespacho(String codigo, String descripcion, String detalle, BigDecimal cantidad, String unidad) {
    }

    public record DespachoDetalle(Integer id, String nroPedido, String tipoPedido, String estado,
                                  LocalDate fechaProgramada, LocalDateTime fechaEntrega, String destino,
                                  String vehiculo, String observacion, String responsable, boolean atrasado,
                                  ClienteDespacho cliente, List<ItemDespacho> items) {
    }

    @Transactional(readOnly = true)
    public DespachoDetalle detalle(Integer id) {
        DespachoFila d = obtener(id);
        record Cab(Integer idCotizacion, String tipo, ClienteDespacho cliente) {
        }
        Cab c = jdbc.queryForObject("""
            SELECT p.id_cotizacion, co.tipo, cl.nombre, cl.ci_nit, cl.telefono, cl.direccion, cl.destino_habitual
              FROM triguero.despacho d
              JOIN triguero.pedido p ON p.id_pedido = d.id_pedido
              JOIN triguero.cotizacion co ON co.id_cotizacion = p.id_cotizacion
              JOIN triguero.cliente cl ON cl.id_cliente = p.id_cliente
             WHERE d.id_despacho = ?
            """, (rs, i) -> new Cab(rs.getInt(1), rs.getString(2), new ClienteDespacho(rs.getString(3),
            rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7))), id);
        List<ItemDespacho> items = new ArrayList<>(jdbc.query("""
            SELECT pr.codigo, pr.nombre,
                   CASE dc.tipo_medida WHEN 'M2' THEN 'Para ' || replace(trim(to_char(dc.medida_solicitada, 'FM999999.00')), '.', ',') || ' m²'
                                       WHEN 'ML' THEN 'Para ' || replace(trim(to_char(dc.medida_solicitada, 'FM999999.00')), '.', ',') || ' ml'
                   END,
                   dc.cantidad, u.abreviatura
              FROM triguero.detalle_cotizacion dc
              JOIN triguero.producto pr ON pr.id_producto = dc.id_producto
              JOIN triguero.unidad_medida u ON u.id_unidad = pr.id_unidad
             WHERE dc.id_cotizacion = ?
             ORDER BY dc.id_detalle_cotizacion
            """, (rs, i) -> new ItemDespacho(rs.getString(1), rs.getString(2), rs.getString(3), rs.getBigDecimal(4),
            rs.getString(5)), c.idCotizacion()));
        // Cotizacion de viguetas: piezas por serie y complementos con sus dimensiones.
        items.addAll(jdbc.query("""
            SELECT NULL::varchar,
                   CASE tipo_item WHEN 'VIGUETA' THEN 'Vigueta ' || COALESCE(serie, '')
                                  WHEN 'PLASTOFORMO' THEN COALESCE(complemento, 'Plastoformo')
                                  ELSE COALESCE(complemento, 'Casetón') END,
                   CASE WHEN tipo_item = 'VIGUETA'
                        THEN 'Largo ' || replace(trim(to_char(medida, 'FM990.00')), '.', ',') || ' m'
                             || COALESCE(' · ' || aceros || ' aceros por pieza', '')
                        ELSE replace(trim(to_char(alto, 'FM990.000')), '.', ',') || ' × ' || replace(trim(to_char(ancho, 'FM990.000')), '.', ',')
                             || ' × ' || replace(trim(to_char(largo, 'FM990.000')), '.', ',') || ' m' END,
                   cantidad, 'pza'
              FROM triguero.detalle_cotizacion_vigueta
             WHERE id_cotizacion = ?
             ORDER BY CASE tipo_item WHEN 'VIGUETA' THEN 0 ELSE 1 END, id_detalle
            """, (rs, i) -> new ItemDespacho(rs.getString(1), rs.getString(2), rs.getString(3), rs.getBigDecimal(4),
            rs.getString(5)), c.idCotizacion()));
        return new DespachoDetalle(d.id(), d.nroPedido(), c.tipo(), d.estado(), d.fechaProgramada(), d.fechaEntrega(),
            d.destino(), d.vehiculo(), d.observacion(), d.responsable(), d.atrasado(), c.cliente(), items);
    }

    /** Deja constancia en la bitacora de quien imprimio la orden de despacho. */
    public void registrarImpresion(Integer id, String nroPedido, UsuarioAutenticado autor) {
        bitacora.registrar(autor.id(), "IMPRIMIR", "despacho", id.longValue(), Map.of("pedido", nroPedido));
    }

    private DespachoFila obtener(Integer id) {
        List<DespachoFila> r = jdbc.query(SELECT + " WHERE d.id_despacho = ?", (rs, i) -> fila(rs),
            CotizacionService.hoy(), id);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Despacho");
        }
        return r.get(0);
    }

    @Transactional
    public DespachoFila programar(Integer idPedido, LocalDate fecha, String destino, String vehiculo,
                                  String observacion, UsuarioAutenticado autor) {
        record Ped(String estado, String nro, String destino) {
        }
        List<Ped> r = jdbc.query("""
            SELECT p.estado, p.nro_pedido, cl.destino_habitual
              FROM triguero.pedido p JOIN triguero.cliente cl ON cl.id_cliente = p.id_cliente
             WHERE p.id_pedido = ? FOR UPDATE OF p
            """, (rs, i) -> new Ped(rs.getString(1), rs.getString(2), rs.getString(3)), idPedido);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Pedido");
        }
        Ped p = r.get(0);
        if (!"VALIDADO".equals(p.estado())) {
            throw NegocioException.conflicto("Solo se despachan pedidos validados; el pedido " + p.nro() + " esta "
                + p.estado());
        }
        Integer activos = jdbc.queryForObject("""
            SELECT COUNT(*) FROM triguero.despacho
             WHERE id_pedido = ? AND estado IN ('PROGRAMADO', 'EN_RUTA', 'ENTREGADO')
            """, Integer.class, idPedido);
        if (activos != null && activos > 0) {
            throw NegocioException.conflicto("El pedido " + p.nro() + " ya tiene un despacho programado o entregado");
        }
        if (fecha == null || fecha.isBefore(CotizacionService.hoy())) {
            throw NegocioException.invalido("La fecha programada no puede ser anterior a hoy");
        }
        String dest = TercerosService.vacio(destino) != null ? destino.trim() : p.destino();
        if (dest == null || dest.isBlank()) {
            throw NegocioException.invalido("Indique el destino de la entrega");
        }
        Integer id = jdbc.queryForObject("""
            INSERT INTO triguero.despacho (id_pedido, id_usuario, fecha_programada, destino, vehiculo, observacion)
            VALUES (?, ?, ?, ?, ?, ?) RETURNING id_despacho
            """, Integer.class, idPedido, autor.id(), fecha, dest, TercerosService.vacio(vehiculo),
            TercerosService.vacio(observacion));
        bitacora.registrar(autor.id(), "CREAR", "despacho", id.longValue(),
            Map.of("pedido", p.nro(), "fecha", fecha.toString(), "destino", dest));
        return obtener(id);
    }

    @Transactional
    public DespachoFila cambiarEstado(Integer id, String nuevo, UsuarioAutenticado autor) {
        // El despachador (almacen) solo registra la salida a ruta y la entrega; cancelar es del asesor.
        if (Roles.ALMACEN.equals(autor.rol()) && !Set.of("EN_RUTA", "ENTREGADO").contains(nuevo)) {
            throw NegocioException.prohibido("El almacen solo registra la salida a ruta y la entrega del despacho");
        }
        DespachoFila d = obtener(id);
        Set<String> permitidos = TRANSICIONES.getOrDefault(d.estado(), Set.of());
        if (!permitidos.contains(nuevo)) {
            throw NegocioException.conflicto("El despacho esta " + d.estado() + "; no puede pasar a " + nuevo);
        }
        jdbc.update("""
            UPDATE triguero.despacho
               SET estado = ?, id_usuario = ?, fecha_entrega = CASE WHEN ? = 'ENTREGADO' THEN ? ELSE fecha_entrega END
             WHERE id_despacho = ?
            """, nuevo, autor.id(), nuevo, CotizacionService.ahora(), id);
        if ("ENTREGADO".equals(nuevo)) {
            // Respaldo de la entrega: la venta del pedido (si existe) queda despachada.
            jdbc.update("""
                UPDATE triguero.venta SET estado = 'DESPACHADA'
                 WHERE estado = 'REGISTRADA'
                   AND id_cotizacion = (SELECT p.id_cotizacion FROM triguero.despacho d
                                          JOIN triguero.pedido p ON p.id_pedido = d.id_pedido
                                         WHERE d.id_despacho = ?)
                """, id);
        }
        bitacora.registrar(autor.id(), "MODIFICAR", "despacho", id.longValue(),
            Map.of("pedido", d.nroPedido(), "estadoAnterior", d.estado(), "estadoNuevo", nuevo));
        return obtener(id);
    }

    @Transactional
    public DespachoFila reprogramar(Integer id, LocalDate fecha, String destino, String vehiculo, String observacion,
                                    UsuarioAutenticado autor) {
        DespachoFila d = obtener(id);
        if (!"PROGRAMADO".equals(d.estado())) {
            throw NegocioException.conflicto("Solo se reprograma un despacho PROGRAMADO");
        }
        if (fecha == null || fecha.isBefore(CotizacionService.hoy())) {
            throw NegocioException.invalido("La fecha programada no puede ser anterior a hoy");
        }
        jdbc.update("""
            UPDATE triguero.despacho SET fecha_programada = ?, destino = COALESCE(?, destino), vehiculo = ?, observacion = ?
             WHERE id_despacho = ?
            """, fecha, TercerosService.vacio(destino), TercerosService.vacio(vehiculo),
            TercerosService.vacio(observacion), id);
        bitacora.registrar(autor.id(), "MODIFICAR", "despacho", id.longValue(),
            Map.of("pedido", d.nroPedido(), "fechaAnterior", d.fechaProgramada().toString(), "fechaNueva", fecha.toString()));
        return obtener(id);
    }
}
