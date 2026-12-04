package bo.com.triguero.sistema.service;

import java.sql.Date;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.dto.PanelResumen;
import bo.com.triguero.sistema.dto.PanelResumen.AlertaStock;
import bo.com.triguero.sistema.dto.PanelResumen.CuentasVencidas;
import bo.com.triguero.sistema.dto.PanelResumen.DemandaProyectada;
import bo.com.triguero.sistema.dto.PanelResumen.TipoCambioVigente;
import bo.com.triguero.sistema.dto.PanelResumen.VentaDiaria;
import bo.com.triguero.sistema.dto.PanelResumen.VentasDia;
import bo.com.triguero.sistema.dto.PanelResumen.Comercial;
import bo.com.triguero.sistema.security.Roles;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

@Service
public class PanelService {

    private static final ZoneId ZONA = ZoneId.of("America/La_Paz");

    private final JdbcTemplate jdbc;

    public PanelService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public PanelResumen resumen(UsuarioAutenticado u) {
        LocalDate hoy = LocalDate.now(ZONA);
        // El vendedor no accede al historial de ventas ni a la cartera de la empresa.
        if (Roles.esVendedor(u)) {
            return new PanelResumen(hoy, null, null, null, tipoCambioVigente(), List.of(), alertasStock(),
                demandaProyectada(hoy), comercial(hoy, u.id()));
        }
        return new PanelResumen(
            hoy,
            ventasDelDia(hoy),
            ventasDelDia(hoy.minusDays(1)),
            cuentasVencidas(hoy),
            tipoCambioVigente(),
            ventasUltimos7Dias(hoy),
            alertasStock(),
            demandaProyectada(hoy),
            comercial(hoy, null));
    }

    /** Resumen de cotizaciones y pedidos; idUsuario != null limita a los del vendedor. */
    private Comercial comercial(LocalDate hoy, Integer idUsuario) {
        // idUsuario es un entero del token (no texto del usuario): no hay riesgo de inyeccion.
        String filtro = idUsuario == null ? "" : " AND id_usuario = " + idUsuario.intValue();
        String sql = "SELECT (SELECT COUNT(*) FROM triguero.cotizacion WHERE fecha >= ? AND fecha < ?" + filtro + ")::int,"
            + " (SELECT COALESCE(SUM(total), 0) FROM triguero.cotizacion WHERE fecha >= ? AND fecha < ?" + filtro + "),"
            + " (SELECT COUNT(*) FROM triguero.cotizacion WHERE estado = 'PENDIENTE'" + filtro + ")::int,"
            + " (SELECT COUNT(*) FROM triguero.pedido WHERE estado = 'SOLICITADO'" + filtro + ")::int,"
            + " (SELECT COALESCE(SUM(saldo), 0) FROM triguero.pedido WHERE estado <> 'ANULADO'" + filtro + ")";
        return jdbc.queryForObject(sql,
            (rs, i) -> new Comercial(rs.getInt(1), rs.getBigDecimal(2), rs.getInt(3), rs.getInt(4), rs.getBigDecimal(5)),
            Date.valueOf(hoy), Date.valueOf(hoy.plusDays(1)), Date.valueOf(hoy), Date.valueOf(hoy.plusDays(1)));
    }

    private VentasDia ventasDelDia(LocalDate dia) {
        return jdbc.queryForObject("""
                SELECT COUNT(*)::int, COALESCE(SUM(total), 0), COALESCE(SUM(utilidad), 0)
                  FROM triguero.venta
                 WHERE estado <> 'ANULADA' AND fecha >= ? AND fecha < ?
                """,
            (rs, i) -> new VentasDia(rs.getInt(1), rs.getBigDecimal(2), rs.getBigDecimal(3)),
            Date.valueOf(dia), Date.valueOf(dia.plusDays(1)));
    }

    private CuentasVencidas cuentasVencidas(LocalDate hoy) {
        return jdbc.queryForObject("""
                SELECT COUNT(*)::int, COUNT(DISTINCT id_cliente)::int, COALESCE(SUM(saldo), 0)
                  FROM triguero.cuenta_cobrar
                 WHERE saldo > 0 AND (estado = 'VENCIDA'
                       OR (estado IN ('PENDIENTE', 'PARCIAL') AND fecha_vencimiento < ?))
                """,
            (rs, i) -> new CuentasVencidas(rs.getInt(1), rs.getInt(2), rs.getBigDecimal(3)),
            Date.valueOf(hoy));
    }

    private TipoCambioVigente tipoCambioVigente() {
        List<TipoCambioVigente> r = jdbc.query("""
                SELECT fecha, valor_compra, valor_venta, fuente,
                       LEAD(valor_venta) OVER (ORDER BY fecha DESC) AS anterior
                  FROM triguero.tipo_cambio
                 WHERE tipo = 'OFICIAL'
                 ORDER BY fecha DESC
                 LIMIT 2
                """,
            (rs, i) -> new TipoCambioVigente(rs.getObject(1, LocalDate.class), rs.getBigDecimal(2),
                rs.getBigDecimal(3), rs.getString(4), rs.getBigDecimal(5)));
        return r.isEmpty() ? null : r.get(0);
    }

    private List<VentaDiaria> ventasUltimos7Dias(LocalDate hoy) {
        return jdbc.query("""
                SELECT d::date,
                       COALESCE(SUM(v.total), 0),
                       COALESCE(SUM(v.utilidad), 0)
                  FROM generate_series(?::date - 6, ?::date, INTERVAL '1 day') d
                  LEFT JOIN triguero.venta v
                         ON v.fecha >= d AND v.fecha < d + INTERVAL '1 day' AND v.estado <> 'ANULADA'
                 GROUP BY d
                 ORDER BY d
                """,
            (rs, i) -> new VentaDiaria(rs.getObject(1, LocalDate.class), rs.getBigDecimal(2), rs.getBigDecimal(3)),
            Date.valueOf(hoy), Date.valueOf(hoy));
    }

    private List<AlertaStock> alertasStock() {
        // RN-14: el stock llego al stock minimo.
        return jdbc.query("""
                SELECT p.id_producto, p.codigo, p.nombre, u.abreviatura, p.stock_actual, p.stock_minimo
                  FROM triguero.producto p
                  JOIN triguero.unidad_medida u ON u.id_unidad = p.id_unidad
                 WHERE p.activo AND p.stock_minimo > 0 AND p.stock_actual <= p.stock_minimo
                 ORDER BY (p.stock_actual / NULLIF(p.stock_minimo, 0)), p.nombre
                 LIMIT 8
                """,
            (rs, i) -> new AlertaStock(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getString(4),
                rs.getBigDecimal(5), rs.getBigDecimal(6)));
    }

    private List<DemandaProyectada> demandaProyectada(LocalDate hoy) {
        // Seccion 4.8.5: demanda de la semana siguiente con el modelo activo (RN-17, RN-18).
        return jdbc.query("""
                SELECT DISTINCT ON (pv.id_producto)
                       pv.id_producto, p.nombre, u.abreviatura, pv.periodo_inicio,
                       pv.cantidad_proyectada, pv.limite_inferior, pv.limite_superior, p.stock_actual
                  FROM triguero.proyeccion_venta pv
                  JOIN triguero.modelo_prediccion m ON m.id_modelo = pv.id_modelo AND m.activo
                  JOIN triguero.producto p ON p.id_producto = pv.id_producto
                  JOIN triguero.unidad_medida u ON u.id_unidad = p.id_unidad
                 WHERE pv.granularidad = 'SEMANAL'
                   AND pv.periodo_inicio = date_trunc('week', ?::date + 7)::date
                 ORDER BY pv.id_producto, pv.fecha_generacion DESC
                """,
            (rs, i) -> new DemandaProyectada(rs.getInt(1), rs.getString(2), rs.getString(3),
                rs.getObject(4, LocalDate.class), rs.getBigDecimal(5), rs.getBigDecimal(6),
                rs.getBigDecimal(7), rs.getBigDecimal(8)),
            Date.valueOf(hoy))
            .stream()
            .sorted((a, b) -> b.cantidadProyectada().compareTo(a.cantidadProyectada()))
            .limit(6)
            .toList();
    }
}
