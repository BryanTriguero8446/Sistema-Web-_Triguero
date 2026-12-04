package bo.com.triguero.sistema.dto;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public final class PedidoDtos {

    private PedidoDtos() {
    }

    public record PedidoSolicitud(@NotNull Integer idCotizacion, @Size(max = 300) String observacion) {
    }

    public record PagoSolicitud(
        @NotNull @DecimalMin("0.01") @DecimalMax("99999999") @Digits(integer = 12, fraction = 2) BigDecimal monto,
        @NotNull @Pattern(regexp = "EFECTIVO|TRANSFERENCIA|QR") String metodo,
        @NotNull @Pattern(regexp = "ADELANTO|PAGO") String tipo,
        @Size(max = 50) String referencia) {
    }

    public record PedidoFila(
        Integer id, String nroPedido, Integer idCotizacion, String nroCotizacion, String tipoCotizacion,
        String cliente, String vendedor, LocalDateTime fechaSolicitud, BigDecimal total, BigDecimal totalPagado,
        BigDecimal saldo, String estado, String estadoPago) {
    }

    public record PagoDto(Integer id, LocalDateTime fecha, String tipo, BigDecimal monto, String metodo,
                          String referencia, String usuario) {
    }

    public record PedidoDetalle(PedidoFila pedido, String clienteTelefono, String validadoPor,
                                LocalDateTime fechaValidacion, String observacion, BigDecimal adelantoSugerido,
                                List<PagoDto> pagos) {
    }
}
