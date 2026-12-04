package bo.com.triguero.sistema.controller;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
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
import bo.com.triguero.sistema.security.UsuarioAutenticado;
import bo.com.triguero.sistema.service.VentaPdfService;
import bo.com.triguero.sistema.service.VentaService;
import bo.com.triguero.sistema.service.VentaService.Convertible;
import bo.com.triguero.sistema.service.VentaService.ItemSolicitud;
import bo.com.triguero.sistema.service.VentaService.ListadoVentas;
import bo.com.triguero.sistema.service.VentaService.VentaDetalle;
import bo.com.triguero.sistema.service.VentaService.VentaSolicitud;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Punto de venta: administrador y asesor. La anulacion es solo del administrador. */
@RestController
@RequestMapping("/api/v1/ventas")
@PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
public class VentaController {

    private final VentaService ventas;
    private final VentaPdfService pdf;

    public VentaController(VentaService ventas, VentaPdfService pdf) {
        this.ventas = ventas;
        this.pdf = pdf;
    }

    public record Item(@NotNull Integer idProducto, @NotNull @DecimalMin("0.01") BigDecimal cantidad) {
    }

    public record NuevaVenta(
        Integer idCliente,
        @NotNull @Pattern(regexp = "MOSTRADOR|TELEFONO|WHATSAPP") String canal,
        @NotNull @Pattern(regexp = "CONTADO|TRANSFERENCIA|CREDITO") String tipoPago,
        @DecimalMin("0") BigDecimal descuento,
        @Size(max = 200) String observacion,
        @NotEmpty @Size(max = 60) List<@Valid Item> items) {
    }

    public record Conversion(
        @NotNull @Pattern(regexp = "MOSTRADOR|TELEFONO|WHATSAPP") String canal,
        @Pattern(regexp = "CONTADO|TRANSFERENCIA|CREDITO") String tipoPago) {
    }

    public record Anulacion(@NotBlank @Size(max = 150) String motivo) {
    }

    @GetMapping
    public ListadoVentas listar(
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate desde,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate hasta,
        @RequestParam(required = false) String estado, @RequestParam(required = false) String tipoPago,
        @RequestParam(required = false) String q, @RequestParam(defaultValue = "0") int pagina,
        @RequestParam(defaultValue = "20") int tamanio) {
        return ventas.listar(desde, hasta, estado, tipoPago, q, pagina, tamanio, UsuarioActual.obtener());
    }

    @GetMapping("/convertibles")
    public List<Convertible> convertibles() {
        return ventas.convertibles();
    }

    @GetMapping("/{id}")
    public VentaDetalle detalle(@PathVariable Integer id) {
        return ventas.detalle(id, UsuarioActual.obtener());
    }

    @PostMapping
    public ResponseEntity<VentaDetalle> registrar(@Valid @RequestBody NuevaVenta n) {
        List<ItemSolicitud> items = n.items().stream().map(i -> new ItemSolicitud(i.idProducto(), i.cantidad()))
            .toList();
        return ResponseEntity.status(HttpStatus.CREATED).body(ventas.registrar(new VentaSolicitud(n.idCliente(),
            n.canal(), n.tipoPago(), n.descuento(), n.observacion(), items), UsuarioActual.obtener()));
    }

    @PostMapping("/desde-pedido/{idPedido}")
    public ResponseEntity<VentaDetalle> desdePedido(@PathVariable Integer idPedido,
                                                    @Valid @RequestBody Conversion c) {
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(ventas.desdePedido(idPedido, c.canal(), UsuarioActual.obtener()));
    }

    @PostMapping("/desde-cotizacion/{idCotizacion}")
    public ResponseEntity<VentaDetalle> desdeCotizacion(@PathVariable Integer idCotizacion,
                                                        @Valid @RequestBody Conversion c) {
        return ResponseEntity.status(HttpStatus.CREATED).body(ventas.desdeCotizacion(idCotizacion, c.canal(),
            c.tipoPago() == null ? "CONTADO" : c.tipoPago(), UsuarioActual.obtener()));
    }

    @PatchMapping("/{id}/anular")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public VentaDetalle anular(@PathVariable Integer id, @Valid @RequestBody Anulacion a) {
        return ventas.anular(id, a.motivo(), UsuarioActual.obtener());
    }

    @GetMapping("/{id}/pdf")
    public ResponseEntity<byte[]> nota(@PathVariable Integer id) {
        UsuarioAutenticado u = UsuarioActual.obtener();
        VentaDetalle d = ventas.detalle(id, u);
        byte[] b = pdf.generar(d, u.nombre(), LocalDateTime.now(ZoneId.of("America/La_Paz")));
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF)
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.inline()
                .filename("nota-venta-" + d.venta().nro() + ".pdf").build().toString())
            .body(b);
    }
}
