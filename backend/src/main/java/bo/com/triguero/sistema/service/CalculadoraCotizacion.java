package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * Calculo de cantidades del cotizador (seccion 4.4.6):
 *
 *   Cantidad = ceil(Medida solicitada (m2 o ml) x Rendimiento (unidades por m2 o ml))
 *
 * Se redondea hacia arriba porque los materiales se venden por unidades
 * completas (RN-12). Se usa BigDecimal para evitar errores de redondeo.
 */
public final class CalculadoraCotizacion {

    public static final String M2 = "M2";
    public static final String ML = "ML";
    public static final String UNIDAD = "UNIDAD";

    private CalculadoraCotizacion() {
    }

    public static boolean porMedida(String tipoMedida) {
        return M2.equals(tipoMedida) || ML.equals(tipoMedida);
    }

    /** Cantidad de unidades de venta para una medida en m2 o ml. */
    public static BigDecimal cantidadPorMedida(BigDecimal medida, BigDecimal rendimiento) {
        if (medida == null || medida.signum() <= 0) {
            throw new IllegalArgumentException("La medida debe ser mayor que cero");
        }
        if (rendimiento == null || rendimiento.signum() <= 0) {
            throw new IllegalArgumentException("El producto no tiene rendimiento configurado");
        }
        return medida.multiply(rendimiento).setScale(0, RoundingMode.CEILING).setScale(2);
    }

    public static BigDecimal subtotal(BigDecimal cantidad, BigDecimal precio) {
        return cantidad.multiply(precio).setScale(2, RoundingMode.HALF_UP);
    }
}
