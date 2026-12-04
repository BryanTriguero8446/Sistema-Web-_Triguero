package bo.com.triguero.sistema.dto;

import java.math.BigDecimal;
import java.time.LocalDate;

import bo.com.triguero.sistema.entity.Cliente;
import bo.com.triguero.sistema.entity.Producto;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public final class CatalogoDtos {

    private CatalogoDtos() {
    }

    public record ProductoResumen(
        Integer id, String codigo, String nombre, String marca, String categoria,
        String unidad, String unidadNombre, BigDecimal precioVenta, BigDecimal stockActual,
        BigDecimal rendimiento, String tipoMedida,
        /** Precio segun el costo promedio ponderado (RN-06): se usa al modificar una cotizacion. */
        BigDecimal precioActualizado) {

        public static ProductoResumen de(Producto p) {
            return new ProductoResumen(p.getId(), p.getCodigo(), p.getNombre(), p.getMarca(),
                p.getCategoria().getNombre(), p.getUnidad().getAbreviatura(), p.getUnidad().getNombre(),
                p.getPrecioVenta(), p.getStockActual(), p.getRendimiento(), p.getTipoMedida(),
                bo.com.triguero.sistema.service.PrecioService.precioActual(p));
        }
    }

    public record ClienteResumen(
        Integer id, String tipoCliente, String nombre, String ciNit, String telefono, String destinoHabitual) {

        public static ClienteResumen de(Cliente c) {
            return new ClienteResumen(c.getId(), c.getTipoCliente(), c.getNombre(), c.getCiNit(), c.getTelefono(),
                c.getDestinoHabitual());
        }
    }

    /** Registro rapido de un cliente eventual desde el cotizador (CU09, paso 1). */
    public record ClienteNuevo(
        @NotBlank @Size(max = 120) String nombre,
        @Size(max = 20) String ciNit,
        @Size(max = 20) @Pattern(regexp = "^[0-9+ ()-]*$", message = "solo digitos y signos + ( ) -") String telefono,
        @Size(max = 200) String direccion) {
    }

    public record TipoCambioVigente(LocalDate fecha, String tipo, BigDecimal valorCompra, BigDecimal valorVenta,
                                    String fuente, BigDecimal valorAnterior) {
    }
}
