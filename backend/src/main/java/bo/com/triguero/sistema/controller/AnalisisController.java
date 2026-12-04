package bo.com.triguero.sistema.controller;

import java.time.LocalDate;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import bo.com.triguero.sistema.security.UsuarioActual;
import bo.com.triguero.sistema.service.ProyeccionService;
import bo.com.triguero.sistema.service.ProyeccionService.EstadoProyecciones;
import bo.com.triguero.sistema.service.ProyeccionService.SerieDetalle;
import bo.com.triguero.sistema.service.ReporteService;
import bo.com.triguero.sistema.service.ReporteService.Reporte;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

/** Reportes gerenciales y proyecciones de demanda (administrador y asesor). */
@RestController
@RequestMapping("/api/v1")
@PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
public class AnalisisController {

    private final ReporteService reportes;
    private final ProyeccionService proyecciones;

    public AnalisisController(ReporteService reportes, ProyeccionService proyecciones) {
        this.reportes = reportes;
        this.proyecciones = proyecciones;
    }

    @GetMapping("/reportes")
    public Reporte reporte(
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate desde,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate hasta) {
        return reportes.generar(desde, hasta, UsuarioActual.obtener());
    }

    @GetMapping("/proyecciones")
    public EstadoProyecciones proyecciones() {
        return proyecciones.estado();
    }

    @GetMapping("/proyecciones/productos/{id}")
    public SerieDetalle serie(@PathVariable Integer id) {
        return proyecciones.serie(id);
    }

    public record Generacion(@Min(1) @Max(12) Integer horizonte, @Min(2) @Max(26) Integer semanasPrueba) {
    }

    /** Entrena y compara los modelos; el elegido queda como unico activo (RN-17). Solo administrador. */
    @PostMapping("/proyecciones/generar")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public EstadoProyecciones generar(@Valid @RequestBody(required = false) Generacion g) {
        int h = g == null || g.horizonte() == null ? 4 : g.horizonte();
        int p = g == null || g.semanasPrueba() == null ? 8 : g.semanasPrueba();
        return proyecciones.generar(h, p, UsuarioActual.obtener());
    }
}
