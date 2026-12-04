package bo.com.triguero.sistema.controller;

import java.time.LocalDate;
import java.util.List;
import java.util.Locale;

import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import bo.com.triguero.sistema.dto.CatalogoDtos.ClienteNuevo;
import bo.com.triguero.sistema.dto.CatalogoDtos.ClienteResumen;
import bo.com.triguero.sistema.dto.CatalogoDtos.ProductoResumen;
import bo.com.triguero.sistema.dto.CatalogoDtos.TipoCambioVigente;
import bo.com.triguero.sistema.entity.Cliente;
import bo.com.triguero.sistema.repository.ClienteRepository;
import bo.com.triguero.sistema.repository.ProductoRepository;
import bo.com.triguero.sistema.security.UsuarioActual;
import bo.com.triguero.sistema.service.BitacoraService;
import jakarta.validation.Valid;

/** Consultas de catalogo usadas por el cotizador y el punto de venta. */
@RestController
@RequestMapping("/api/v1")
public class CatalogoController {

    private final ProductoRepository productos;
    private final ClienteRepository clientes;
    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;

    public CatalogoController(ProductoRepository productos, ClienteRepository clientes, JdbcTemplate jdbc,
                              BitacoraService bitacora) {
        this.productos = productos;
        this.clientes = clientes;
        this.jdbc = jdbc;
        this.bitacora = bitacora;
    }

    /** Divide el texto en hasta tres palabras y arma un patron LIKE por palabra. */
    static String[] patrones(String q) {
        String[] p = {"%%", "%%", "%%"};
        if (q == null) {
            return p;
        }
        String[] palabras = q.trim().toLowerCase(Locale.ROOT)
            .replace("%", "").replace("_", "").split("\\s+");
        int n = 0;
        for (String w : palabras) {
            if (!w.isEmpty() && n < 3) {
                p[n++] = "%" + w + "%";
            }
        }
        return p;
    }

    private static PageRequest pagina(int limite) {
        return PageRequest.of(0, Math.min(Math.max(limite, 1), 50));
    }

    @GetMapping("/productos")
    @Transactional(readOnly = true)
    public List<ProductoResumen> buscarProductos(@RequestParam(defaultValue = "") String q,
                                                 @RequestParam(defaultValue = "20") int limite) {
        String[] p = patrones(q);
        return productos.buscarActivos(p[0], p[1], p[2], pagina(limite)).stream().map(ProductoResumen::de).toList();
    }

    @GetMapping("/clientes")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','VENDEDOR')")
    public List<ClienteResumen> buscarClientes(@RequestParam(defaultValue = "") String q,
                                               @RequestParam(defaultValue = "15") int limite) {
        String[] p = patrones(q);
        return clientes.buscarActivos(p[0], p[1], p[2], pagina(limite)).stream().map(ClienteResumen::de).toList();
    }

    @PostMapping("/clientes")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','VENDEDOR')")
    @Transactional
    public ResponseEntity<ClienteResumen> registrarCliente(@Valid @RequestBody ClienteNuevo n) {
        Cliente c = new Cliente();
        c.setTipoCliente("EVENTUAL");
        c.setNombre(n.nombre().trim());
        c.setCiNit(vacioANulo(n.ciNit()));
        c.setTelefono(vacioANulo(n.telefono()));
        c.setDireccion(vacioANulo(n.direccion()));
        c = clientes.save(c);
        bitacora.registrar(UsuarioActual.obtener().id(), "CREAR", "cliente", c.getId().longValue(), null);
        return ResponseEntity.status(HttpStatus.CREATED).body(ClienteResumen.de(c));
    }

    /** Tipo de cambio vigente: ultimo OFICIAL registrado (seccion 4.6.1). */
    @GetMapping("/tipos-cambio/vigente")
    public ResponseEntity<TipoCambioVigente> tipoCambioVigente() {
        List<TipoCambioVigente> r = jdbc.query("""
                SELECT fecha, tipo, valor_compra, valor_venta, fuente,
                       LEAD(valor_venta) OVER (ORDER BY fecha DESC) AS anterior
                  FROM triguero.tipo_cambio
                 WHERE tipo = 'OFICIAL'
                 ORDER BY fecha DESC
                 LIMIT 2
                """,
            (rs, i) -> new TipoCambioVigente(rs.getObject(1, LocalDate.class), rs.getString(2), rs.getBigDecimal(3),
                rs.getBigDecimal(4), rs.getString(5), rs.getBigDecimal(6)));
        return r.isEmpty() ? ResponseEntity.noContent().build() : ResponseEntity.ok(r.get(0));
    }

    private static String vacioANulo(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
