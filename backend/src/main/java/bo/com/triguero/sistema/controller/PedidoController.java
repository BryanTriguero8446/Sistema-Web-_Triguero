package bo.com.triguero.sistema.controller;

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

import bo.com.triguero.sistema.dto.CotizacionDtos.Pagina;
import bo.com.triguero.sistema.dto.PedidoDtos.PagoSolicitud;
import bo.com.triguero.sistema.dto.PedidoDtos.PedidoDetalle;
import bo.com.triguero.sistema.dto.PedidoDtos.PedidoFila;
import bo.com.triguero.sistema.dto.PedidoDtos.PedidoSolicitud;
import bo.com.triguero.sistema.security.UsuarioActual;
import bo.com.triguero.sistema.service.PedidoService;
import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1/pedidos")
@PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','VENDEDOR')")
public class PedidoController {

    private final PedidoService servicio;

    public PedidoController(PedidoService servicio) {
        this.servicio = servicio;
    }

    @GetMapping
    public Pagina<PedidoFila> listar(@RequestParam(required = false) String estado,
                                     @RequestParam(required = false) String q,
                                     @RequestParam(defaultValue = "0") int pagina,
                                     @RequestParam(defaultValue = "20") int tamanio) {
        return servicio.listar(estado, q, pagina, tamanio, UsuarioActual.obtener());
    }

    @GetMapping("/{id}")
    public PedidoDetalle obtener(@PathVariable Integer id) {
        return servicio.obtener(id, UsuarioActual.obtener());
    }

    /** Solicitud de pedido desde una cotizacion vigente (los tres roles). */
    @PostMapping
    public ResponseEntity<PedidoDetalle> solicitar(@Valid @RequestBody PedidoSolicitud s) {
        return ResponseEntity.status(HttpStatus.CREATED).body(servicio.solicitar(s, UsuarioActual.obtener()));
    }

    @PatchMapping("/{id}/validar")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public PedidoDetalle validar(@PathVariable Integer id) {
        return servicio.validar(id, UsuarioActual.obtener());
    }

    @PatchMapping("/{id}/anular")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public PedidoDetalle anular(@PathVariable Integer id) {
        return servicio.anular(id, UsuarioActual.obtener());
    }

    /** Adelantos y pagos parciales: solo administrador y asesor comercial. */
    @PostMapping("/{id}/pagos")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public ResponseEntity<PedidoDetalle> registrarPago(@PathVariable Integer id, @Valid @RequestBody PagoSolicitud s) {
        return ResponseEntity.status(HttpStatus.CREATED).body(servicio.registrarPago(id, s, UsuarioActual.obtener()));
    }
}
