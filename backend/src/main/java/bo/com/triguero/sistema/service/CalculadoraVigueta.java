package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;

/**
 * Calculo de la cotizacion de viguetas (formato PAGOS_VIGUETAS.xlsx):
 *
 *  Vigueta:      metros = cantidad x medida;  subtotal = precio por metro x metros
 *  Plastoformo / caseton: precio unitario = alto x ancho x largo x precio m3;
 *                subtotal = precio unitario x cantidad
 *  Fabrica:      subtotal x (1 - descuento de la empresa)
 *  Transporte:   km x 2 x (precio combustible / km por litro + mantenimiento por km)  (ida y vuelta)
 *  Gastos:       transporte + overoles x costo por overol + grua + otros
 *  Precio final: precio de lista + gastos; el incremento se prorratea entre
 *                los items segun su participacion en el precio de lista.
 *  Ganancia:     precio final - precio a pagar a fabrica - gastos
 *  Adelanto:     20 % del precio a pagar a fabrica
 *
 * Clase pura (sin base de datos) para poder probarla de forma aislada.
 */
public final class CalculadoraVigueta {

    public static final String VIGUETA = "VIGUETA";
    public static final String PLASTOFORMO = "PLASTOFORMO";
    public static final String CASETON = "CASETON";
    public static final BigDecimal TASA_ADELANTO = new BigDecimal("0.20");
    public static final BigDecimal COSTO_OVEROL = new BigDecimal("55.00");

    private static final BigDecimal CIEN = new BigDecimal("100");
    private static final BigDecimal DOS = new BigDecimal("2");

    private CalculadoraVigueta() {
    }

    /** Item ya resuelto: precioBase es el precio por metro (vigueta) o por m3 (bloques). */
    public record Entrada(String tipo, String serie, BigDecimal cantidad, BigDecimal medida, BigDecimal alto,
                          BigDecimal ancho, BigDecimal largo, BigDecimal precioBase, BigDecimal descuento,
                          Short aceros) {
    }

    public record Item(Entrada entrada, BigDecimal metros, BigDecimal precioUnitario, BigDecimal subtotalLista,
                       BigDecimal subtotalFabrica, BigDecimal participacion, BigDecimal incremento,
                       BigDecimal subtotalFinal, BigDecimal precioUnitarioFinal) {
    }

    public record Resultado(List<Item> items, BigDecimal precioLista, BigDecimal precioFabrica,
                            BigDecimal totalGastos, BigDecimal precioFinal, BigDecimal adelantoFabrica,
                            BigDecimal ganancia) {
    }

    static BigDecimal m2(BigDecimal v) {
        return v.setScale(2, RoundingMode.HALF_UP);
    }

    /** Costo de transporte ida y vuelta. */
    public static BigDecimal transporte(BigDecimal km, BigDecimal precioCombustible, BigDecimal rendimientoKmLitro,
                                        BigDecimal mantenimientoKm) {
        if (km == null || precioCombustible == null || rendimientoKmLitro == null || rendimientoKmLitro.signum() <= 0) {
            throw new IllegalArgumentException("Indique km, precio del combustible y rendimiento (km por litro)");
        }
        BigDecimal porKm = precioCombustible.divide(rendimientoKmLitro, 6, RoundingMode.HALF_UP)
            .add(mantenimientoKm == null ? BigDecimal.ZERO : mantenimientoKm);
        return m2(km.multiply(DOS).multiply(porKm));
    }

    public static Resultado calcular(List<Entrada> entradas, BigDecimal totalGastos) {
        if (entradas.isEmpty()) {
            throw new IllegalArgumentException("Agregue al menos una vigueta, plastoformo o caseton");
        }
        BigDecimal gastos = totalGastos == null ? BigDecimal.ZERO : m2(totalGastos);

        // 1. Precio de lista y de fabrica por item.
        List<BigDecimal[]> base = new ArrayList<>();   // {metros, precioUnitario, lista, fabrica}
        BigDecimal lista = BigDecimal.ZERO;
        BigDecimal fabrica = BigDecimal.ZERO;
        for (Entrada e : entradas) {
            BigDecimal metros = null;
            BigDecimal pu;
            BigDecimal sub;
            if (VIGUETA.equals(e.tipo())) {
                metros = m2(e.cantidad().multiply(e.medida()));
                pu = e.precioBase().setScale(4, RoundingMode.HALF_UP);
                sub = m2(pu.multiply(metros));
            } else {
                pu = e.alto().multiply(e.ancho()).multiply(e.largo()).multiply(e.precioBase())
                    .setScale(4, RoundingMode.HALF_UP);
                sub = m2(pu.multiply(e.cantidad()));
            }
            BigDecimal fab = m2(sub.multiply(BigDecimal.ONE.subtract(e.descuento())));
            base.add(new BigDecimal[] {metros, pu, sub, fab});
            lista = lista.add(sub);
            fabrica = fabrica.add(fab);
        }

        // 2. Prorrateo del incremento segun la participacion en el precio de lista.
        BigDecimal[] incrementos = new BigDecimal[entradas.size()];
        BigDecimal asignado = BigDecimal.ZERO;
        int mayor = 0;
        for (int i = 0; i < entradas.size(); i++) {
            BigDecimal sub = base.get(i)[2];
            incrementos[i] = lista.signum() == 0 ? BigDecimal.ZERO
                : m2(gastos.multiply(sub).divide(lista, 10, RoundingMode.HALF_UP));
            asignado = asignado.add(incrementos[i]);
            if (sub.compareTo(base.get(mayor)[2]) > 0) {
                mayor = i;
            }
        }
        // El centavo de diferencia por redondeo se asigna al item de mayor valor.
        incrementos[mayor] = incrementos[mayor].add(gastos.subtract(asignado));

        List<Item> items = new ArrayList<>();
        for (int i = 0; i < entradas.size(); i++) {
            Entrada e = entradas.get(i);
            BigDecimal[] b = base.get(i);
            BigDecimal participacion = lista.signum() == 0 ? BigDecimal.ZERO
                : b[2].multiply(CIEN).divide(lista, 2, RoundingMode.HALF_UP);
            BigDecimal fin = b[2].add(incrementos[i]);
            BigDecimal divisor = VIGUETA.equals(e.tipo()) ? b[0] : e.cantidad();
            BigDecimal puFinal = divisor.signum() == 0 ? BigDecimal.ZERO : fin.divide(divisor, 4, RoundingMode.HALF_UP);
            items.add(new Item(e, b[0], b[1], b[2], b[3], participacion, incrementos[i], fin, puFinal));
        }

        BigDecimal precioFinal = lista.add(gastos);
        BigDecimal adelanto = m2(fabrica.multiply(TASA_ADELANTO));
        BigDecimal ganancia = precioFinal.subtract(fabrica).subtract(gastos);
        return new Resultado(items, lista, fabrica, gastos, precioFinal, adelanto, ganancia);
    }
}
