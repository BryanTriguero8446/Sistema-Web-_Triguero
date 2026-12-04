package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.entity.Producto;
import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/**
 * Precio actual de un producto segun el costo promedio ponderado (RN-06):
 *
 *   costo de referencia = max(costo promedio ponderado del Kardex, costo de reposicion)
 *   precio actual       = costo de referencia x (1 + margen de utilidad)
 *
 * Se usa al modificar una cotizacion antigua y en "Costos y precios" para que
 * el administrador actualice el precio de venta de los articulos.
 */
@Service
public class PrecioService {

    private static final BigDecimal CIEN = new BigDecimal("100");

    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;

    public PrecioService(JdbcTemplate jdbc, BitacoraService bitacora) {
        this.jdbc = jdbc;
        this.bitacora = bitacora;
    }

    /** Precio segun el costo promedio ponderado; si no hay costo registrado, el precio vigente. */
    public static BigDecimal precioActual(BigDecimal costoPromedio, BigDecimal costoReposicion, BigDecimal margen,
                                          BigDecimal precioVigente) {
        BigDecimal cpp = costoPromedio == null ? BigDecimal.ZERO : costoPromedio;
        BigDecimal rep = costoReposicion == null ? BigDecimal.ZERO : costoReposicion;
        BigDecimal referencia = cpp.max(rep);
        if (referencia.signum() <= 0) {
            return precioVigente;
        }
        BigDecimal m = margen == null ? BigDecimal.ZERO : margen;
        return referencia.multiply(BigDecimal.ONE.add(m.divide(CIEN, 6, RoundingMode.HALF_UP)))
            .setScale(2, RoundingMode.HALF_UP);
    }

    public static BigDecimal precioActual(Producto p) {
        return precioActual(p.getCostoPromedio(), p.getCostoReposicion(), p.getMargenUtilidad(), p.getPrecioVenta());
    }

    public record PrecioSugerido(Integer id, String codigo, String nombre, String unidad, BigDecimal stock,
                                 BigDecimal costoPromedio, BigDecimal costoReposicion, BigDecimal margen,
                                 BigDecimal precioVigente, BigDecimal precioActual, BigDecimal diferencia) {
    }

    @Transactional(readOnly = true)
    public List<PrecioSugerido> sugeridos() {
        return jdbc.query("""
                SELECT p.id_producto, p.codigo, p.nombre, u.abreviatura, p.stock_actual, p.costo_promedio,
                       p.costo_reposicion, p.margen_utilidad, p.precio_venta
                  FROM triguero.producto p JOIN triguero.unidad_medida u ON u.id_unidad = p.id_unidad
                 WHERE p.activo ORDER BY p.nombre
                """, (rs, i) -> {
            BigDecimal actual = precioActual(rs.getBigDecimal(6), rs.getBigDecimal(7), rs.getBigDecimal(8),
                rs.getBigDecimal(9));
            return new PrecioSugerido(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getString(4),
                rs.getBigDecimal(5), rs.getBigDecimal(6), rs.getBigDecimal(7), rs.getBigDecimal(8), rs.getBigDecimal(9),
                actual, actual.subtract(rs.getBigDecimal(9)));
        });
    }

    /** Actualiza el precio de venta al precio actual (promedio ponderado) y deja historial (RN-07). */
    @Transactional
    public int aprobar(List<Integer> ids, UsuarioAutenticado autor) {
        if (ids == null || ids.isEmpty()) {
            throw NegocioException.invalido("Seleccione al menos un producto");
        }
        int n = 0;
        List<Map<String, Object>> cambios = new ArrayList<>();
        for (PrecioSugerido s : sugeridos()) {
            if (!ids.contains(s.id()) || s.diferencia().signum() == 0) {
                continue;
            }
            jdbc.update("UPDATE triguero.producto SET precio_venta = ? WHERE id_producto = ?", s.precioActual(), s.id());
            jdbc.update("""
                INSERT INTO triguero.historial_precio
                    (id_producto, id_usuario, costo_anterior, costo_nuevo, precio_anterior, precio_nuevo, motivo)
                VALUES (?, ?, ?, ?, ?, ?, 'MANUAL')
                """, s.id(), autor.id(), s.costoPromedio(), s.costoPromedio(), s.precioVigente(), s.precioActual());
            Map<String, Object> c = new LinkedHashMap<>();
            c.put("producto", s.codigo());
            c.put("anterior", s.precioVigente());
            c.put("nuevo", s.precioActual());
            cambios.add(c);
            n++;
        }
        if (n > 0) {
            bitacora.registrar(autor.id(), "MODIFICAR", "precio", null, Map.of("cambios", cambios));
        }
        return n;
    }
}
