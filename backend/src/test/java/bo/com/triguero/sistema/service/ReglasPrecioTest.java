package bo.com.triguero.sistema.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;

import org.junit.jupiter.api.Test;

import bo.com.triguero.sistema.security.UsuarioAutenticado;

class ReglasPrecioTest {

    private static BigDecimal bd(String v) {
        return new BigDecimal(v);
    }

    @Test
    void precioActual_costoPromedioPorMargen() {
        // CPP Bs 55,00 y margen 12 % -> 55 x 1,12 = 61,60
        assertThat(PrecioService.precioActual(bd("55.0000"), null, bd("12"), bd("62.00"))).isEqualByComparingTo("61.60");
    }

    @Test
    void precioActual_usaElMayorEntrePromedioYReposicion() {
        // RN-06: reposicion 60,18 > CPP 58,45 -> 60,18 x 1,15 = 69,21
        assertThat(PrecioService.precioActual(bd("58.4533"), bd("60.18"), bd("15"), bd("69.00")))
            .isEqualByComparingTo("69.21");
    }

    @Test
    void precioActual_sinCosto_mantienePrecioVigente() {
        assertThat(PrecioService.precioActual(BigDecimal.ZERO, null, bd("20"), bd("85.00"))).isEqualByComparingTo("85.00");
    }

    @Test
    void viguetas_vendedorOperaConCincoPorCientoAdicional() {
        UsuarioAutenticado vendedor = new UsuarioAutenticado(2, "vendedor", "Vendedor", "VENDEDOR");
        UsuarioAutenticado admin = new UsuarioAutenticado(1, "admin", "Admin", "ADMINISTRADOR");
        UsuarioAutenticado asesor = new UsuarioAutenticado(3, "asesor", "Asesor", "ASESOR");
        // VT10 Bs 28,20/m -> vendedor 29,61; admin y asesor al precio regular
        assertThat(ViguetaService.precioMetroPara(bd("28.20"), vendedor)).isEqualByComparingTo("29.61");
        assertThat(ViguetaService.precioMetroPara(bd("28.20"), admin)).isEqualByComparingTo("28.20");
        assertThat(ViguetaService.precioMetroPara(bd("28.20"), asesor)).isEqualByComparingTo("28.20");
    }
}
