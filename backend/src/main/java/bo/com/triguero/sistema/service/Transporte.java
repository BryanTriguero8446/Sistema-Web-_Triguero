package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import bo.com.triguero.sistema.dto.ViguetaDtos.TramoResultado;
import bo.com.triguero.sistema.dto.ViguetaDtos.TramoTransporte;
import bo.com.triguero.sistema.exception.NegocioException;

/**
 * Costo de transporte de una cotizacion (general o de viguetas): suma de tramos
 * con monto MANUAL o CALCULADO por km (ida y vuelta, ver CalculadoraVigueta).
 */
public final class Transporte {

    private Transporte() {
    }

    public record Resuelto(List<TramoResultado> tramos, BigDecimal total) {
    }

    public static Resuelto resolver(List<TramoTransporte> solicitados) {
        List<TramoResultado> tramos = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        if (solicitados == null) {
            return new Resuelto(tramos, total);
        }
        for (TramoTransporte t : solicitados) {
            BigDecimal monto;
            if ("CALCULADO".equals(t.modo())) {
                try {
                    monto = CalculadoraVigueta.transporte(t.km(), t.precioCombustible(), t.rendimientoKmLitro(),
                        t.mantenimientoKm());
                } catch (IllegalArgumentException e) {
                    throw NegocioException.invalido(e.getMessage());
                }
                tramos.add(new TramoResultado("CALCULADO", t.descripcion(), monto, t.km(), t.precioCombustible(),
                    t.rendimientoKmLitro(), t.mantenimientoKm() == null ? BigDecimal.ZERO : t.mantenimientoKm()));
            } else {
                if (t.monto() == null) {
                    throw NegocioException.invalido("Indique el monto del transporte");
                }
                monto = CalculadoraVigueta.m2(t.monto());
                tramos.add(new TramoResultado("MANUAL", t.descripcion(), monto, null, null, null, null));
            }
            total = total.add(monto);
        }
        return new Resuelto(tramos, total);
    }
}
