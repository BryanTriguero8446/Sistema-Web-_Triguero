package bo.com.triguero.sistema.controller;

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
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import bo.com.triguero.sistema.dto.CotizacionDtos.CotizacionDetalle;
import bo.com.triguero.sistema.dto.CotizacionDtos.CotizacionFila;
import bo.com.triguero.sistema.dto.CotizacionDtos.CotizacionSolicitud;
import bo.com.triguero.sistema.dto.CotizacionDtos.EstadoSolicitud;
import bo.com.triguero.sistema.dto.CotizacionDtos.Pagina;
import bo.com.triguero.sistema.security.UsuarioActual;
import bo.com.triguero.sistema.security.UsuarioAutenticado;
import bo.com.triguero.sistema.service.CotizacionPdfService;
import bo.com.triguero.sistema.service.CotizacionService;
import bo.com.triguero.sistema.service.ViguetaPdfService;
import bo.com.triguero.sistema.service.ViguetaService;
import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1/cotizaciones")
@PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','VENDEDOR')")
public class CotizacionController {

    private final CotizacionService servicio;
    private final CotizacionPdfService pdf;
    private final ViguetaService viguetas;
    private final ViguetaPdfService pdfViguetas;

    public CotizacionController(CotizacionService servicio, CotizacionPdfService pdf, ViguetaService viguetas,
                                ViguetaPdfService pdfViguetas) {
        this.servicio = servicio;
        this.pdf = pdf;
        this.viguetas = viguetas;
        this.pdfViguetas = pdfViguetas;
    }

    /** El vendedor solo recibe sus propias cotizaciones. */
    @GetMapping
    public Pagina<CotizacionFila> listar(@RequestParam(required = false) String estado,
                                         @RequestParam(required = false) String tipo,
                                         @RequestParam(required = false) String q,
                                         @RequestParam(defaultValue = "0") int pagina,
                                         @RequestParam(defaultValue = "20") int tamanio) {
        return servicio.listar(estado, tipo, q, pagina, tamanio, UsuarioActual.obtener());
    }

    @GetMapping("/{id}")
    public CotizacionDetalle obtener(@PathVariable Integer id) {
        return servicio.obtener(id, UsuarioActual.obtener());
    }

    @PostMapping
    public ResponseEntity<CotizacionDetalle> crear(@Valid @RequestBody CotizacionSolicitud solicitud) {
        return ResponseEntity.status(HttpStatus.CREATED).body(servicio.crear(solicitud, UsuarioActual.obtener()));
    }

    /** Modifica una cotizacion pendiente o vencida con los precios actuales (costo promedio ponderado). */
    @PutMapping("/{id}")
    public CotizacionDetalle modificar(@PathVariable Integer id, @Valid @RequestBody CotizacionSolicitud solicitud) {
        return servicio.modificar(id, solicitud, UsuarioActual.obtener());
    }

    @PatchMapping("/{id}/estado")
    public CotizacionDetalle cambiarEstado(@PathVariable Integer id, @Valid @RequestBody EstadoSolicitud s) {
        return servicio.cambiarEstado(id, s.estado(), UsuarioActual.obtener());
    }

    @GetMapping("/{id}/pdf")
    public ResponseEntity<byte[]> descargarPdf(@PathVariable Integer id) {
        UsuarioAutenticado u = UsuarioActual.obtener();
        CotizacionDetalle c = servicio.obtener(id, u);
        byte[] bytes = "VIGUETAS".equals(c.tipo())
            ? pdfViguetas.generar(viguetas.obtener(id, u))
            : pdf.generar(c);
        return ResponseEntity.ok()
            .contentType(MediaType.APPLICATION_PDF)
            .header(HttpHeaders.CONTENT_DISPOSITION,
                ContentDisposition.inline().filename(c.nroCotizacion() + ".pdf").build().toString())
            .body(bytes);
    }
}
