package bo.com.triguero.sistema;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;

import org.junit.jupiter.api.Test;

import bo.com.triguero.sistema.service.CalculadoraCotizacion;

class CalculadoraCotizacionTest {

    private static BigDecimal bd(String v) {
        return new BigDecimal(v);
    }

    @Test
    void ejemploDelDocumento_estuco37_5m2_redondeaA14Bolsas() {
        // Seccion 4.4.6: 37,5 m2 x 0,35 bolsas/m2 = 13,125 -> 14 bolsas (RN-12)
        assertThat(CalculadoraCotizacion.cantidadPorMedida(bd("37.50"), bd("0.3500"))).isEqualByComparingTo("14");
    }

    @Test
    void resultadoExacto_noSeRedondea() {
        assertThat(CalculadoraCotizacion.cantidadPorMedida(bd("10"), bd("0.5"))).isEqualByComparingTo("5");
    }

    @Test
    void fraccionMinima_redondeaHaciaArriba() {
        assertThat(CalculadoraCotizacion.cantidadPorMedida(bd("0.01"), bd("0.0834"))).isEqualByComparingTo("1");
    }

    @Test
    void fierroPorMetroLineal() {
        // 120 ml con barras de 12 m (0,0834 barras por ml) = 10,008 -> 11 barras
        assertThat(CalculadoraCotizacion.cantidadPorMedida(bd("120"), bd("0.0834"))).isEqualByComparingTo("11");
    }

    @Test
    void sinRendimiento_esError() {
        assertThatThrownBy(() -> CalculadoraCotizacion.cantidadPorMedida(bd("10"), null))
            .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void subtotal_redondeaACentavos() {
        assertThat(CalculadoraCotizacion.subtotal(bd("14"), bd("48.50"))).isEqualByComparingTo("679.00");
        assertThat(CalculadoraCotizacion.subtotal(bd("2.35"), bd("10.33"))).isEqualByComparingTo("24.28");
    }
}
