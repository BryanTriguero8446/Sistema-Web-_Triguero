package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import bo.com.triguero.sistema.exception.NegocioException;

/**
 * Reglas de coherencia de cantidades:
 *  - Un producto cuya unidad no es fraccionable (bolsa, barra, pieza) solo se
 *    cotiza, vende o compra en cantidades enteras: no existe "media bolsa".
 *  - Las unidades fraccionables (kilogramo, metro) admiten hasta 2 decimales.
 *  - Ninguna linea supera 999 999 unidades.
 */
@Component
public class ReglasCantidad {

    public static final BigDecimal MAXIMO = new BigDecimal("999999");

    private final JdbcTemplate jdbc;

    public ReglasCantidad(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** true si el valor no tiene parte decimal (2,00 es entero; 2,50 no). */
    public static boolean esEntero(BigDecimal v) {
        return v.signum() == 0 || v.stripTrailingZeros().scale() <= 0;
    }

    /** Verifica una cantidad ya conociendo la unidad del producto. */
    public static void verificar(String producto, String unidad, boolean fraccionable, BigDecimal cantidad) {
        if (cantidad == null || cantidad.signum() <= 0) {
            throw NegocioException.invalido("\"" + producto + "\": la cantidad debe ser mayor a cero");
        }
        if (cantidad.compareTo(MAXIMO) > 0) {
            throw NegocioException.invalido("\"" + producto + "\": la cantidad no puede superar " + MAXIMO);
        }
        if (cantidad.stripTrailingZeros().scale() > 2) {
            throw NegocioException.invalido("\"" + producto + "\": la cantidad admite hasta 2 decimales");
        }
        if (!fraccionable && !esEntero(cantidad)) {
            throw NegocioException.invalido("\"" + producto + "\" se vende por " + unidad.toLowerCase()
                + ": la cantidad debe ser un numero entero");
        }
    }

    /** Verifica una cantidad leyendo la unidad del producto desde la base. */
    public void verificar(Integer idProducto, BigDecimal cantidad) {
        List<Object[]> r = jdbc.query("""
            SELECT p.nombre, u.nombre, u.fraccionable
              FROM triguero.producto p JOIN triguero.unidad_medida u ON u.id_unidad = p.id_unidad
             WHERE p.id_producto = ?
            """, (rs, i) -> new Object[] {rs.getString(1), rs.getString(2), rs.getBoolean(3)}, idProducto);
        if (r.isEmpty()) {
            throw NegocioException.invalido("Producto no disponible: " + idProducto);
        }
        verificar((String) r.get(0)[0], (String) r.get(0)[1], (Boolean) r.get(0)[2], cantidad);
    }
}
