package bo.com.triguero.sistema.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import bo.com.triguero.sistema.dto.CatalogoDtos.ClienteResumen;
import bo.com.triguero.sistema.dto.ViguetaDtos.TramoResultado;
import bo.com.triguero.sistema.dto.ViguetaDtos.TramoTransporte;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public final class CotizacionDtos {

    private CotizacionDtos() {
    }

    /** Linea solicitada: con medida (M2/ML) o con cantidad directa (UNIDAD). */
    public record LineaSolicitud(
        @NotNull Integer idProducto,
        @NotNull @Pattern(regexp = "M2|ML|UNIDAD") String tipoMedida,
        @DecimalMin(value = "0.01") @DecimalMax("9999999") @Digits(integer = 10, fraction = 2) BigDecimal medida,
        @DecimalMin(value = "0.01") @DecimalMax("9999999") @Digits(integer = 10, fraction = 2) BigDecimal cantidad) {
    }

    public record CotizacionSolicitud(
        Integer idCliente,
        LocalDate fechaValidez,
        @NotEmpty @Size(max = 50) List<@Valid LineaSolicitud> lineas,
        /** Tramos de transporte (opcional): se suman al total de la cotizacion. */
        @Size(max = 20) List<@Valid TramoTransporte> transporte) {
    }

    public record EstadoSolicitud(@NotNull @Pattern(regexp = "ACEPTADA|RECHAZADA") String estado) {
    }

    public record LineaDetalle(
        Integer idProducto, String codigo, String producto, String unidad, String tipoMedida,
        BigDecimal medidaSolicitada, BigDecimal cantidad, BigDecimal precioUnitario, BigDecimal subtotal) {
    }

    public record CotizacionDetalle(
        Integer id, String nroCotizacion, String tipo, LocalDateTime fecha, LocalDate fechaValidez,
        LocalDateTime validaHasta, String estado, BigDecimal total, ClienteResumen cliente, String vendedor,
        List<LineaDetalle> lineas,
        BigDecimal subtotalProductos, BigDecimal costoTransporte, List<TramoResultado> transporte) {
    }

    public record CotizacionFila(
        Integer id, String nroCotizacion, String tipo, LocalDateTime fecha, LocalDate fechaValidez,
        LocalDateTime validaHasta, String estado, BigDecimal total, String cliente, String vendedor, int items,
        Integer idPedido) {
    }

    public record Pagina<T>(List<T> contenido, long total, int pagina, int tamanio) {
    }
}
