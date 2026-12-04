package bo.com.triguero.sistema.controller;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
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

import bo.com.triguero.sistema.security.Roles;
import bo.com.triguero.sistema.security.UsuarioActual;
import bo.com.triguero.sistema.service.PrecioService;
import bo.com.triguero.sistema.service.PrecioService.PrecioSugerido;
import bo.com.triguero.sistema.service.Transporte;
import bo.com.triguero.sistema.service.Transporte.Tarifa;
import bo.com.triguero.sistema.service.UsuarioService;
import bo.com.triguero.sistema.service.UsuarioService.UsuarioFila;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Usuarios, precios (promedio ponderado) y tarifas de transporte externo. */
@RestController
@RequestMapping("/api/v1")
public class AdministracionController {

    private final UsuarioService usuarios;
    private final PrecioService precios;
    private final Transporte transporte;

    public AdministracionController(UsuarioService usuarios, PrecioService precios, Transporte transporte) {
        this.usuarios = usuarios;
        this.precios = precios;
        this.transporte = transporte;
    }

    /* ------------------------------ usuarios ------------------------------ */

    public record UsuarioNuevo(@NotBlank @Size(max = 100) String nombre, @NotBlank @Size(max = 40) String username,
                               @NotBlank String rol, @Size(max = 20) String telefono,
                               @NotBlank @Size(max = 100) String clave) {
    }

    public record UsuarioCambio(@Size(max = 100) String nombre, String rol, @Size(max = 20) String telefono,
                                Boolean activo) {
    }

    public record ClaveNueva(@NotBlank @Size(max = 100) String clave) {
    }

    @GetMapping("/usuarios")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public List<UsuarioFila> listarUsuarios() {
        return usuarios.listar();
    }

    @PostMapping("/usuarios")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<UsuarioFila> crearUsuario(@Valid @RequestBody UsuarioNuevo n) {
        return ResponseEntity.status(HttpStatus.CREATED).body(
            usuarios.crear(n.nombre(), n.username(), n.rol(), n.telefono(), n.clave(), UsuarioActual.obtener()));
    }

    @PatchMapping("/usuarios/{id}")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public UsuarioFila actualizarUsuario(@PathVariable Integer id, @Valid @RequestBody UsuarioCambio c) {
        return usuarios.actualizar(id, c.nombre(), c.rol(), c.telefono(), c.activo(), UsuarioActual.obtener());
    }

    @PostMapping("/usuarios/{id}/clave")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<Void> restablecerClave(@PathVariable Integer id, @Valid @RequestBody ClaveNueva c) {
        usuarios.restablecerClave(id, c.clave(), UsuarioActual.obtener());
        return ResponseEntity.noContent().build();
    }

    /* ------------------------------ precios ------------------------------ */

    public record AprobarPrecios(@NotEmpty List<Integer> ids) {
    }

    /** Precio actual de cada producto segun el costo promedio ponderado (RN-06). */
    @GetMapping("/precios/sugeridos")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public List<PrecioSugerido> preciosSugeridos() {
        return precios.sugeridos();
    }

    @PostMapping("/precios/aprobar")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public Map<String, Integer> aprobarPrecios(@Valid @RequestBody AprobarPrecios a) {
        return Map.of("actualizados", precios.aprobar(a.ids(), UsuarioActual.obtener()));
    }

    /* ------------------------- tarifas de transporte ------------------------- */

    public record TarifaSolicitud(@NotBlank @Size(max = 80) String destino,
                                  @NotNull @DecimalMin("800") @DecimalMax("999999") BigDecimal monto, Boolean activo) {
    }

    @GetMapping("/tarifas-transporte")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','VENDEDOR')")
    public List<Tarifa> tarifas(@RequestParam(defaultValue = "false") boolean todas) {
        return transporte.tarifas(todas && Roles.esAdmin(UsuarioActual.obtener()));
    }

    @PostMapping("/tarifas-transporte")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<Tarifa> crearTarifa(@Valid @RequestBody TarifaSolicitud t) {
        return ResponseEntity.status(HttpStatus.CREATED).body(
            transporte.guardarTarifa(null, t.destino(), t.monto(), true, UsuarioActual.obtener()));
    }

    @PutMapping("/tarifas-transporte/{id}")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public Tarifa actualizarTarifa(@PathVariable Integer id, @Valid @RequestBody TarifaSolicitud t) {
        return transporte.guardarTarifa(id, t.destino(), t.monto(), t.activo(), UsuarioActual.obtener());
    }
}
