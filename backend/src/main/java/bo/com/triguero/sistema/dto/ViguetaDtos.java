package bo.com.triguero.sistema.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import bo.com.triguero.sistema.dto.CatalogoDtos.ClienteResumen;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Cotizacion de viguetas, plastoformo y casetones (formato PAGOS_VIGUETAS). */
public final class ViguetaDtos {

    private ViguetaDtos() {
    }

    /* ----------------------------- catalogo ----------------------------- */

    /** rangoMin / rangoMax: largo recomendado por la fabrica (null = sin rango). */
    public record SerieDto(Integer id, String serie, BigDecimal precioMetro, Short aceros, BigDecimal rangoMin,
                           BigDecimal rangoMax) {
    }

    /** Tipo de complemento (plastoformo / caseton) con su precio por m3 y descuento de fabrica. */
    public record ComplementoDto(Integer id, String nombre, BigDecimal precioM3, BigDecimal descuento) {
    }

    /** recargo: 0,05 cuando quien consulta es VENDEDOR (los precios por metro ya lo incluyen). */
    public record EmpresaDto(Integer id, String nombre, BigDecimal descuentoVigueta, BigDecimal precioM3Plastoformo,
                             BigDecimal descuentoPlastoformo, List<SerieDto> series,
                             List<ComplementoDto> complementos, BigDecimal recargo) {
    }

    public record ComplementoActualizar(@NotNull @DecimalMin("0.01") @DecimalMax("99999") BigDecimal precioM3,
                                        @NotNull @DecimalMin("0") @DecimalMax("1") BigDecimal descuento) {
    }

    public record EmpresaActualizar(
        @NotNull @DecimalMin("0") @DecimalMax("1") BigDecimal descuentoVigueta,
        @NotNull @DecimalMin("0") @DecimalMax("99999") BigDecimal precioM3Plastoformo,
        @NotNull @DecimalMin("0") @DecimalMax("1") BigDecimal descuentoPlastoformo) {
    }

    public record SerieActualizar(@NotNull @DecimalMin("0.01") @DecimalMax("99999") BigDecimal precioMetro,
                                  @Min(0) @Max(50) Short aceros) {
    }

    public record SerieNueva(@NotNull Integer idEmpresa, @NotBlank @Size(max = 20) String serie,
                             @NotNull @DecimalMin("0.01") @DecimalMax("99999") BigDecimal precioMetro,
                             @Min(0) @Max(50) Short aceros) {
    }

    /* ----------------------------- solicitud ----------------------------- */

    public record ItemVigueta(
        @NotNull @DecimalMin("1") @DecimalMax("99999") @Digits(integer = 5, fraction = 0) BigDecimal cantidad,
        @NotNull @DecimalMin("0.01") @DecimalMax("12") BigDecimal medida,
        @NotBlank @Size(max = 20) String serie,
        /** Solo el administrador puede enviar un precio distinto al de lista. */
        @DecimalMin("0.01") @DecimalMax("99999") BigDecimal precioMetro) {
    }

    public record ItemBloque(
        @NotNull @DecimalMin("1") @DecimalMax("99999") @Digits(integer = 5, fraction = 0) BigDecimal cantidad,
        @NotNull @DecimalMin("0.001") @DecimalMax("6") BigDecimal alto,
        @NotNull @DecimalMin("0.001") @DecimalMax("6") BigDecimal ancho,
        @NotNull @DecimalMin("0.001") @DecimalMax("6") BigDecimal largo,
        /** Tipo de complemento de la empresa; null = precio general por m3 de la empresa. */
        Integer idComplemento) {
    }

    /** Tramo de transporte: monto MANUAL o CALCULADO por km, combustible y mantenimiento. */
    public record TramoTransporte(
        @NotNull @Pattern(regexp = "MANUAL|CALCULADO|EXTERNO") String modo,
        @Size(max = 80) String descripcion,
        @DecimalMin("0") @DecimalMax("999999") BigDecimal monto,
        @DecimalMin("0.1") @DecimalMax("5000") BigDecimal km,
        @DecimalMin("0.01") @DecimalMax("1000") BigDecimal precioCombustible,
        @DecimalMin("0.1") @DecimalMax("100") BigDecimal rendimientoKmLitro,
        @DecimalMin("0") @DecimalMax("1000") BigDecimal mantenimientoKm,
        /** Tarifa del transporte externo (modo EXTERNO). */
        Integer idTarifa) {
    }

    public record ViguetaSolicitud(
        Integer idCliente,
        LocalDate fechaValidez,
        Integer idEmpresaVigueta,
        Integer idEmpresaPlastoformo,
        /* Ajustes de precio: solo ADMINISTRADOR. */
        @DecimalMin("0") @DecimalMax("1") BigDecimal descuentoVigueta,
        @DecimalMin("0") @DecimalMax("1") BigDecimal descuentoPlastoformo,
        @DecimalMin("0") @DecimalMax("99999") BigDecimal precioM3,
        @DecimalMin("0") @DecimalMax("9999") BigDecimal costoOverol,
        @Size(max = 40) List<@Valid ItemVigueta> viguetas,
        @Size(max = 40) List<@Valid ItemBloque> plastoformos,
        @Size(max = 40) List<@Valid ItemBloque> casetones,
        @Size(max = 20) List<@Valid TramoTransporte> transporte,
        @Min(0) @Max(200) Integer cantidadOveroles,
        @DecimalMin("0") @DecimalMax("999999") BigDecimal costoGrua,
        @DecimalMin("0") @DecimalMax("999999") BigDecimal otrosGastos,
        @Size(max = 300) String observacion) {
    }

    /* ----------------------------- resultado ----------------------------- */

    public record ItemResultado(
        String tipo, String serie, BigDecimal cantidad, BigDecimal medida, BigDecimal alto, BigDecimal ancho,
        BigDecimal largo, BigDecimal metrosLineales, BigDecimal precioUnitario, BigDecimal subtotalLista,
        BigDecimal descuento, BigDecimal subtotalFabrica, BigDecimal participacion, BigDecimal incremento,
        BigDecimal subtotalFinal, BigDecimal precioUnitarioFinal, Short aceros, String complemento) {
    }

    public record TramoResultado(String modo, String descripcion, BigDecimal monto, BigDecimal km,
                                 BigDecimal precioCombustible, BigDecimal rendimientoKmLitro,
                                 BigDecimal mantenimientoKm, Integer idTarifa) {
    }

    /**
     * Resultado del calculo. precioFabrica, descuentos y ganancia solo se
     * informan al administrador (son null para los demas roles).
     */
    public record ViguetaCalculo(
        List<ItemResultado> items, List<TramoResultado> transporte,
        BigDecimal descuentoVigueta, BigDecimal descuentoPlastoformo, BigDecimal precioM3, BigDecimal costoOverol,
        BigDecimal precioLista, BigDecimal costoTransporte, int cantidadOveroles, BigDecimal costoOveroles,
        BigDecimal costoGrua, BigDecimal otrosGastos, BigDecimal totalGastos, BigDecimal precioFinal,
        BigDecimal precioFabrica, BigDecimal adelantoFabrica, BigDecimal ganancia) {
    }

    public record ViguetaDetalle(
        Integer id, String nroCotizacion, LocalDateTime fecha, LocalDate fechaValidez, LocalDateTime validaHasta,
        String estado, ClienteResumen cliente, String vendedor, Integer idEmpresaVigueta, String empresaVigueta,
        Integer idEmpresaPlastoformo, String empresaPlastoformo, String observacion, ViguetaCalculo calculo) {
    }
}
