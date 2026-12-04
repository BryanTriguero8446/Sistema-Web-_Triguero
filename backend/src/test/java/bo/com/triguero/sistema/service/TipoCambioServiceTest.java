package bo.com.triguero.sistema.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.math.BigDecimal;
import java.time.LocalDate;

import org.junit.jupiter.api.Test;

/** Lectura del Tipo de Cambio Oficial desde el HTML del portal del BCB. */
class TipoCambioServiceTest {

    private static final String HTML = """
        <html><head><style>
          .is-tc-oficial .bcb-kpi2-hd{color:red}
          .is-tc-oficial.has-range-label .bcb-kpi2-asof time{display:block}
        </style></head><body>
          <article class="bcb-kpi2-card is-ufv"><time datetime="2026-12-01">01/12</time>
            <span class="bcb-tco-num">3,1234</span></article>
          <article class="bcb-kpi2-card is-tc-oficial">
            <header>Tipo de cambio oficial</header>
            <time datetime="2026-12-04">04 de diciembre</time>
            <span class="bcb-tco-num">12,07</span> Bs por USD
          </article>
        </body></html>
        """;

    @Test
    void leeFechaYValorDelBloqueOficial() {
        TipoCambioService.LecturaBcb l = TipoCambioService.interpretar(HTML);
        assertEquals(LocalDate.of(2026, 12, 4), l.fecha());
        assertEquals(0, new BigDecimal("12.07").compareTo(l.valor()));
    }

    @Test
    void aceptaPuntoDecimal() {
        TipoCambioService.LecturaBcb l = TipoCambioService.interpretar(HTML.replace("12,07", "6.96"));
        assertEquals(0, new BigDecimal("6.96").compareTo(l.valor()));
    }

    @Test
    void fallaSiNoExisteElBloque() {
        assertThrows(IllegalStateException.class, () -> TipoCambioService.interpretar("<html>sin datos</html>"));
    }

    @Test
    void rechazaValoresFueraDeRango() {
        assertThrows(IllegalStateException.class,
            () -> TipoCambioService.interpretar(HTML.replace("12,07", "0,50")));
    }
}
