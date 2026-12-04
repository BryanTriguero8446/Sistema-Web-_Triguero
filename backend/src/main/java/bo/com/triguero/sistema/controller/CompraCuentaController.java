package bo.com.triguero.sistema.controller;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import bo.com.triguero.sistema.security.UsuarioActual;
import bo.com.triguero.sistema.service.CompraService;
import bo.com.triguero.sistema.service.CompraService.CompraDetalle;
import bo.com.triguero.sistema.service.CompraService.CompraSolicitud;
import bo.com.triguero.sistema.service.CompraService.ItemCompra;
import bo.com.triguero.sistema.service.CompraService.ListadoCompras;
import bo.com.triguero.sistema.service.CompraService.TipoCambioVigente;
import bo.com.triguero.sistema.service.CuentaService;
import bo.com.triguero.sistema.service.CuentaService.AbonoSolicitud;
import bo.com.triguero.sistema.service.CuentaService.CuentaDetalle;
import bo.com.triguero.sistema.service.CuentaService.ListadoCuentas;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Compras (administrador y almacen), cuentas por pagar (administrador) y
 * cuentas por cobrar (administrador y asesor).
 */
@RestController
@RequestMapping("/api/v1")
public class CompraCuentaController {

    private final CompraService compras;
    private final CuentaService cuentas;

    public CompraCuentaController(CompraService compras, CuentaService cuentas) {
        this.compras = compras;
        this.cuentas = cuentas;
    }

    /* ------------------------------- compras ------------------------------- */

    public record Item(@NotNull Integer idProducto, @NotNull @DecimalMin("0.01") BigDecimal cantidad,
                       @NotNull @DecimalMin("0") BigDecimal precioUnitario) {
    }

    public record NuevaCompra(
        @NotNull Integer idProveedor,
        @Size(max = 30) String nroDocumento,
        @NotNull LocalDate fechaCompra,
        @NotNull @Pattern(regexp = "BOB|USD") String moneda,
        @NotNull @Pattern(regexp = "ANTICIPADO|CONTADO|CREDITO") String condicionPago,
        LocalDate fechaVencimiento,
        @DecimalMin("0") BigDecimal costoTransporte,
        @DecimalMin("0") BigDecimal otrosCostos,
        boolean recibida,
        @Size(max = 200) String observacion,
        @NotEmpty @Size(max = 80) List<@Valid Item> items) {
    }

    public record Recepcion(LocalDate fecha) {
    }

    public record Anulacion(@NotBlank @Size(max = 150) String motivo) {
    }

    @GetMapping("/compras")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ALMACEN')")
    public ListadoCompras listarCompras(
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate desde,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate hasta,
        @RequestParam(required = false) String estado, @RequestParam(required = false) String q,
        @RequestParam(defaultValue = "0") int pagina, @RequestParam(defaultValue = "20") int tamanio) {
        return compras.listar(desde, hasta, estado, q, pagina, tamanio);
    }

    @GetMapping("/compras/tipo-cambio")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ALMACEN')")
    public TipoCambioVigente tipoCambioCompra(
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fecha) {
        return compras.tipoCambio(fecha);
    }

    @GetMapping("/compras/{id}")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ALMACEN')")
    public CompraDetalle detalleCompra(@PathVariable Integer id) {
        return compras.detalle(id);
    }

    @PostMapping("/compras")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ALMACEN')")
    public ResponseEntity<CompraDetalle> registrarCompra(@Valid @RequestBody NuevaCompra n) {
        List<ItemCompra> items = n.items().stream()
            .map(i -> new ItemCompra(i.idProducto(), i.cantidad(), i.precioUnitario())).toList();
        return ResponseEntity.status(HttpStatus.CREATED).body(compras.registrar(new CompraSolicitud(n.idProveedor(),
            n.nroDocumento(), n.fechaCompra(), n.moneda(), n.condicionPago(), n.fechaVencimiento(),
            n.costoTransporte(), n.otrosCostos(), n.recibida(), n.observacion(), items), UsuarioActual.obtener()));
    }

    @PatchMapping("/compras/{id}/recibir")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ALMACEN')")
    public CompraDetalle recibir(@PathVariable Integer id, @RequestBody(required = false) Recepcion r) {
        return compras.recibir(id, r == null ? null : r.fecha(), UsuarioActual.obtener());
    }

    @PatchMapping("/compras/{id}/anular")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public CompraDetalle anularCompra(@PathVariable Integer id, @Valid @RequestBody Anulacion a) {
        return compras.anular(id, a.motivo(), UsuarioActual.obtener());
    }

    /* ------------------------------- cuentas ------------------------------- */

    public record Abono(@NotNull @DecimalMin("0.01") BigDecimal monto, @NotBlank String metodo,
                        @Size(max = 50) String referencia) {
    }

    @GetMapping("/cuentas-cobrar")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public ListadoCuentas listarCobrar(@RequestParam(required = false) String filtro,
                                       @RequestParam(required = false) String q,
                                       @RequestParam(required = false) Integer idCliente) {
        return cuentas.listarCobrar(filtro, q, idCliente);
    }

    @GetMapping("/cuentas-cobrar/{id}")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public CuentaDetalle detalleCobrar(@PathVariable Integer id) {
        return cuentas.detalleCobrar(id);
    }

    @PostMapping("/cuentas-cobrar/{id}/pagos")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public CuentaDetalle cobrar(@PathVariable Integer id, @Valid @RequestBody Abono a) {
        return cuentas.cobrar(id, new AbonoSolicitud(a.monto(), a.metodo(), a.referencia()), UsuarioActual.obtener());
    }

    @GetMapping("/cuentas-pagar")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ListadoCuentas listarPagar(@RequestParam(required = false) String filtro,
                                      @RequestParam(required = false) String q,
                                      @RequestParam(required = false) Integer idProveedor) {
        return cuentas.listarPagar(filtro, q, idProveedor);
    }

    @GetMapping("/cuentas-pagar/{id}")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public CuentaDetalle detallePagar(@PathVariable Integer id) {
        return cuentas.detallePagar(id);
    }

    @PostMapping("/cuentas-pagar/{id}/pagos")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public CuentaDetalle pagar(@PathVariable Integer id, @Valid @RequestBody Abono a) {
        return cuentas.pagar(id, new AbonoSolicitud(a.monto(), a.metodo(), a.referencia()), UsuarioActual.obtener());
    }
}
