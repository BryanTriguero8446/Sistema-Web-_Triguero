package bo.com.triguero.sistema;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;

import org.junit.jupiter.api.Test;

import bo.com.triguero.sistema.service.CalculadoraVigueta;
import bo.com.triguero.sistema.service.CalculadoraVigueta.Entrada;
import bo.com.triguero.sistema.service.CalculadoraVigueta.Resultado;

class CalculadoraViguetaTest {

    private static BigDecimal bd(String v) {
        return new BigDecimal(v);
    }

    private static Entrada vigueta(String cant, String medida, String precio, String desc) {
        return new Entrada(CalculadoraVigueta.VIGUETA, "VT10", bd(cant), bd(medida), null, null, null, bd(precio), bd(desc), (short) 2);
    }

    private static Entrada bloque(String cant, String alto, String ancho, String largo, String m3, String desc) {
        return new Entrada(CalculadoraVigueta.PLASTOFORMO, null, bd(cant), null, bd(alto), bd(ancho), bd(largo), bd(m3), bd(desc), null);
    }

    @Test
    void viguetaComoElExcel_metrosPorPrecioYDescuento() {
        // 20 viguetas de 4 m serie VT10 (Bs 28,20/m) con 32 % de descuento SOBOPRET
        Resultado r = CalculadoraVigueta.calcular(List.of(vigueta("20", "4", "28.20", "0.32")), BigDecimal.ZERO);
        assertThat(r.items().get(0).metros()).isEqualByComparingTo("80");
        assertThat(r.precioLista()).isEqualByComparingTo("2256.00");
        assertThat(r.precioFabrica()).isEqualByComparingTo("1534.08");
        assertThat(r.adelantoFabrica()).isEqualByComparingTo("306.82");
    }

    @Test
    void plastoformo_altoPorAnchoPorLargoPorPrecioM3() {
        // 0,12 x 0,42 x 1 m x Bs 357,5432 = 18,0202 por pieza; 100 piezas
        Resultado r = CalculadoraVigueta.calcular(List.of(bloque("100", "0.12", "0.42", "1", "357.5432", "0.244")),
            BigDecimal.ZERO);
        assertThat(r.items().get(0).precioUnitario()).isEqualByComparingTo("18.0202");
        assertThat(r.precioLista()).isEqualByComparingTo("1802.02");
        assertThat(r.precioFabrica()).isEqualByComparingTo("1362.33");
    }

    @Test
    void prorrateo_segunParticipacion_yCuadraAlCentavo() {
        // Lista: 2256 (75 %) y 752 (25 %); gastos 1000 -> 750 y 250
        Resultado r = CalculadoraVigueta.calcular(List.of(
            vigueta("20", "4", "28.20", "0.32"),
            vigueta("10", "2", "37.60", "0.32")), bd("1000"));
        assertThat(r.precioLista()).isEqualByComparingTo("3008.00");
        assertThat(r.items().get(0).participacion()).isEqualByComparingTo("75.00");
        assertThat(r.items().get(0).incremento()).isEqualByComparingTo("750.00");
        assertThat(r.items().get(1).incremento()).isEqualByComparingTo("250.00");
        assertThat(r.precioFinal()).isEqualByComparingTo("4008.00");
        // precio final por metro de la primera vigueta: (2256 + 750) / 80
        assertThat(r.items().get(0).precioUnitarioFinal()).isEqualByComparingTo("37.5750");
    }

    @Test
    void prorrateo_conRedondeo_noPierdeCentavos() {
        Resultado r = CalculadoraVigueta.calcular(List.of(
            vigueta("1", "1", "10", "0"), vigueta("1", "1", "10", "0"), vigueta("1", "1", "10", "0")), bd("100"));
        BigDecimal suma = r.items().stream().map(i -> i.incremento()).reduce(BigDecimal.ZERO, BigDecimal::add);
        assertThat(suma).isEqualByComparingTo("100.00");
        assertThat(r.precioFinal()).isEqualByComparingTo("130.00");
    }

    @Test
    void ganancia_esFinalMenosFabricaMenosGastos() {
        Resultado r = CalculadoraVigueta.calcular(List.of(vigueta("20", "4", "28.20", "0.32")), bd("500"));
        // 2756 - 1534,08 - 500 = 721,92 (el descuento de fabrica)
        assertThat(r.ganancia()).isEqualByComparingTo("721.92");
    }

    @Test
    void transporte_idaYVuelta() {
        // 85 km x 2 x (Bs 3,74 / 4 km/l + Bs 0,50/km) = 170 x 1,435 = 243,95
        assertThat(CalculadoraVigueta.transporte(bd("85"), bd("3.74"), bd("4"), bd("0.50"))).isEqualByComparingTo("243.95");
    }
}
