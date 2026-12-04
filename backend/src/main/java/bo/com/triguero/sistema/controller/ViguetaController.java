package bo.com.triguero.sistema.controller;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import bo.com.triguero.sistema.dto.ViguetaDtos.ComplementoActualizar;
import bo.com.triguero.sistema.dto.ViguetaDtos.EmpresaActualizar;
import bo.com.triguero.sistema.dto.ViguetaDtos.EmpresaDto;
import bo.com.triguero.sistema.dto.ViguetaDtos.SerieActualizar;
import bo.com.triguero.sistema.dto.ViguetaDtos.SerieDto;
import bo.com.triguero.sistema.dto.ViguetaDtos.SerieNueva;
import bo.com.triguero.sistema.dto.ViguetaDtos.ViguetaCalculo;
import bo.com.triguero.sistema.dto.ViguetaDtos.ViguetaDetalle;
import bo.com.triguero.sistema.dto.ViguetaDtos.ViguetaSolicitud;
import bo.com.triguero.sistema.security.UsuarioActual;
import bo.com.triguero.sistema.service.ViguetaService;
import jakarta.validation.Valid;

/** Cotizacion de viguetas y catalogo de precios de prefabricados. */
@RestController
@RequestMapping("/api/v1")
@PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','VENDEDOR')")
public class ViguetaController {

    private final ViguetaService servicio;

    public ViguetaController(ViguetaService servicio) {
        this.servicio = servicio;
    }

    @GetMapping("/viguetas/catalogo")
    public List<EmpresaDto> catalogo() {
        return servicio.catalogo(UsuarioActual.obtener());
    }

    /** Edicion de precios: solo el administrador (RN-07). */
    @PutMapping("/viguetas/empresas/{id}")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<Void> actualizarEmpresa(@PathVariable Integer id, @Valid @RequestBody EmpresaActualizar a) {
        servicio.actualizarEmpresa(id, a, UsuarioActual.obtener());
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/viguetas/series/{id}")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<Void> actualizarSerie(@PathVariable Integer id, @Valid @RequestBody SerieActualizar a) {
        servicio.actualizarSerie(id, a, UsuarioActual.obtener());
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/viguetas/complementos/{id}")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<Void> actualizarComplemento(@PathVariable Integer id,
                                                      @Valid @RequestBody ComplementoActualizar a) {
        servicio.actualizarComplemento(id, a, UsuarioActual.obtener());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/viguetas/series")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<SerieDto> crearSerie(@Valid @RequestBody SerieNueva n) {
        return ResponseEntity.status(HttpStatus.CREATED).body(servicio.crearSerie(n, UsuarioActual.obtener()));
    }

    /** Calculo sin guardar, para la vista previa del formulario. */
    @PostMapping("/cotizaciones/viguetas/calcular")
    public ViguetaCalculo calcular(@Valid @RequestBody ViguetaSolicitud s) {
        return servicio.calcular(s, UsuarioActual.obtener());
    }

    @PostMapping("/cotizaciones/viguetas")
    public ResponseEntity<ViguetaDetalle> crear(@Valid @RequestBody ViguetaSolicitud s) {
        return ResponseEntity.status(HttpStatus.CREATED).body(servicio.crear(s, UsuarioActual.obtener()));
    }

    /** Modifica una cotizacion de viguetas pendiente o vencida con los precios actuales. */
    @PutMapping("/cotizaciones/viguetas/{id}")
    public ViguetaDetalle modificar(@PathVariable Integer id, @Valid @RequestBody ViguetaSolicitud s) {
        return servicio.modificar(id, s, UsuarioActual.obtener());
    }

    @GetMapping("/cotizaciones/viguetas/{id}")
    public ViguetaDetalle obtener(@PathVariable Integer id) {
        return servicio.obtener(id, UsuarioActual.obtener());
    }
}
