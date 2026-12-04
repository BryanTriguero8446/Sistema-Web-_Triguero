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
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import bo.com.triguero.sistema.dto.CotizacionDtos.Pagina;
import bo.com.triguero.sistema.security.UsuarioActual;
import bo.com.triguero.sistema.security.UsuarioAutenticado;
import bo.com.triguero.sistema.service.DespachoService;
import bo.com.triguero.sistema.service.DespachoService.DespachoFila;
import bo.com.triguero.sistema.service.DespachoService.PedidoPorDespachar;
import bo.com.triguero.sistema.service.ProductoService;
import bo.com.triguero.sistema.service.ProductoService.Kardex;
import bo.com.triguero.sistema.service.ProductoService.Opcion;
import bo.com.triguero.sistema.service.ProductoService.ProductoFicha;
import bo.com.triguero.sistema.service.ProductoService.ProductoForm;
import bo.com.triguero.sistema.service.TercerosService;
import bo.com.triguero.sistema.service.TercerosService.ClienteFicha;
import bo.com.triguero.sistema.service.TercerosService.ClienteForm;
import bo.com.triguero.sistema.service.TercerosService.ProveedorFila;
import bo.com.triguero.sistema.service.TercerosService.ProveedorForm;
import bo.com.triguero.sistema.service.TipoCambioService;
import bo.com.triguero.sistema.service.TipoCambioService.Registro;
import bo.com.triguero.sistema.service.TipoCambioService.ResultadoBcb;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Tipo de cambio, clientes y proveedores, productos, Kardex y despachos. */
@RestController
@RequestMapping("/api/v1")
public class OperacionesController {

    private final TipoCambioService tipoCambio;
    private final TercerosService terceros;
    private final ProductoService productos;
    private final DespachoService despachos;
    private final bo.com.triguero.sistema.service.DespachoPdfService pdfDespacho;

    public OperacionesController(TipoCambioService tipoCambio, TercerosService terceros, ProductoService productos,
                                 DespachoService despachos,
                                 bo.com.triguero.sistema.service.DespachoPdfService pdfDespacho) {
        this.tipoCambio = tipoCambio;
        this.terceros = terceros;
        this.productos = productos;
        this.despachos = despachos;
        this.pdfDespacho = pdfDespacho;
    }

    /* ------------------------------ tipo de cambio ------------------------------ */

    public record TipoCambioSolicitud(
        @NotNull LocalDate fecha,
        @NotNull @Pattern(regexp = "OFICIAL|REFERENCIAL|NEGOCIADO") String tipo,
        /* Rango de coherencia: Bs 1 a 100 por dolar (el oficial es 6,96). */
        @NotNull @DecimalMin("1") @DecimalMax("100") @Digits(integer = 3, fraction = 4) BigDecimal valorCompra,
        @NotNull @DecimalMin("1") @DecimalMax("100") @Digits(integer = 3, fraction = 4) BigDecimal valorVenta,
        @NotBlank @Size(max = 100) String fuente,
        @Size(max = 200) String observacion) {
    }

    @GetMapping("/tipos-cambio")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public List<Registro> historialTipoCambio(
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate desde,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate hasta,
        @RequestParam(required = false) String tipo) {
        LocalDate h = hasta == null ? LocalDate.now(java.time.ZoneId.of("America/La_Paz")) : hasta;
        return tipoCambio.historial(desde == null ? h.minusDays(90) : desde, h, tipo);
    }

    /** Registro manual (RN-07: solo el administrador). */
    @PostMapping("/tipos-cambio")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<Registro> registrarTipoCambio(@Valid @RequestBody TipoCambioSolicitud s) {
        return ResponseEntity.status(HttpStatus.CREATED).body(tipoCambio.registrar(s.fecha(), s.tipo(),
            s.valorCompra(), s.valorVenta(), s.fuente(), s.observacion(), UsuarioActual.obtener().id()));
    }

    /** Lee el Tipo de Cambio Oficial del portal del BCB y lo registra. */
    @PostMapping("/tipos-cambio/bcb")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResultadoBcb actualizarDesdeBcb() {
        return tipoCambio.actualizarDesdeBcb(UsuarioActual.obtener().id());
    }

    /* ------------------------------ clientes ------------------------------ */

    @GetMapping("/clientes/gestion")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public Pagina<ClienteFicha> listarClientes(@RequestParam(required = false) String q,
                                               @RequestParam(required = false) String tipo,
                                               @RequestParam(defaultValue = "false") boolean inactivos,
                                               @RequestParam(defaultValue = "0") int pagina,
                                               @RequestParam(defaultValue = "20") int tamanio) {
        return terceros.listarClientes(q, tipo, inactivos, pagina, tamanio);
    }

    @GetMapping("/clientes/{id}")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public ClienteFicha cliente(@PathVariable Integer id) {
        return terceros.cliente(id);
    }

    @PostMapping("/clientes/registro")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public ResponseEntity<ClienteFicha> crearCliente(@RequestBody ClienteForm f) {
        return ResponseEntity.status(HttpStatus.CREATED).body(terceros.guardarCliente(null, f, UsuarioActual.obtener()));
    }

    @PutMapping("/clientes/{id}")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public ClienteFicha actualizarCliente(@PathVariable Integer id, @RequestBody ClienteForm f) {
        return terceros.guardarCliente(id, f, UsuarioActual.obtener());
    }

    /* ------------------------------ proveedores ------------------------------ */

    @GetMapping("/proveedores")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','ALMACEN')")
    public List<ProveedorFila> proveedores(@RequestParam(required = false) String q,
                                           @RequestParam(defaultValue = "false") boolean inactivos) {
        return terceros.listarProveedores(q, inactivos);
    }

    @PostMapping("/proveedores")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<ProveedorFila> crearProveedor(@RequestBody ProveedorForm f) {
        return ResponseEntity.status(HttpStatus.CREATED).body(terceros.guardarProveedor(null, f, UsuarioActual.obtener()));
    }

    @PutMapping("/proveedores/{id}")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ProveedorFila actualizarProveedor(@PathVariable Integer id, @RequestBody ProveedorForm f) {
        return terceros.guardarProveedor(id, f, UsuarioActual.obtener());
    }

    /* ------------------------------ productos y Kardex ------------------------------ */

    @GetMapping("/categorias")
    public List<Opcion> categorias() {
        return productos.categorias();
    }

    @GetMapping("/unidades")
    public List<Opcion> unidades() {
        return productos.unidades();
    }

    @GetMapping("/productos/gestion")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public Pagina<ProductoFicha> listarProductos(@RequestParam(required = false) String q,
                                                 @RequestParam(required = false) Integer categoria,
                                                 @RequestParam(defaultValue = "false") boolean inactivos,
                                                 @RequestParam(defaultValue = "false") boolean stockMinimo,
                                                 @RequestParam(defaultValue = "0") int pagina,
                                                 @RequestParam(defaultValue = "25") int tamanio) {
        return productos.listar(q, categoria, inactivos, stockMinimo, pagina, tamanio);
    }

    @PostMapping("/productos")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<ProductoFicha> crearProducto(@RequestBody ProductoForm f) {
        return ResponseEntity.status(HttpStatus.CREATED).body(productos.crear(f, UsuarioActual.obtener()));
    }

    @PutMapping("/productos/{id}")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ProductoFicha actualizarProducto(@PathVariable Integer id, @RequestBody ProductoForm f) {
        return productos.actualizar(id, f, UsuarioActual.obtener());
    }

    /** Kardex de un producto en un rango de fechas (todos los roles). */
    /** El Kardex muestra costos, costo promedio y valor del inventario: no es para el vendedor. */
    @GetMapping("/productos/{id}/kardex")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','ALMACEN')")
    public Kardex kardex(@PathVariable Integer id,
                         @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate desde,
                         @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate hasta) {
        LocalDate h = hasta == null ? LocalDate.now(java.time.ZoneId.of("America/La_Paz")) : hasta;
        return productos.kardex(id, desde == null ? h.minusDays(30) : desde, h);
    }

    /* ------------------------------ despachos ------------------------------ */

    public record DespachoSolicitud(@NotNull Integer idPedido, @NotNull LocalDate fechaProgramada,
                                    @Size(max = 150) String destino, @Size(max = 50) String vehiculo,
                                    @Size(max = 200) String observacion) {
    }

    public record DespachoCambio(LocalDate fechaProgramada, @Size(max = 150) String destino,
                                 @Size(max = 50) String vehiculo, @Size(max = 200) String observacion) {
    }

    public record EstadoDespacho(@NotNull @Pattern(regexp = "EN_RUTA|ENTREGADO|CANCELADO") String estado) {
    }

    @GetMapping("/despachos")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','ALMACEN')")
    public List<DespachoFila> despachos(@RequestParam(required = false) String estado,
                                        @RequestParam(required = false) String q) {
        return despachos.listar(estado, q);
    }

    @GetMapping("/despachos/por-despachar")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','ALMACEN')")
    public List<PedidoPorDespachar> porDespachar() {
        return despachos.porDespachar();
    }

    /** Cantidades a despachar y datos del cliente (sin precios). */
    @GetMapping("/despachos/{id}")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','ALMACEN')")
    public DespachoService.DespachoDetalle detalleDespacho(@PathVariable Integer id) {
        return despachos.detalle(id);
    }

    /** Orden de despacho en PDF (original para almacen y copia para el chofer) con quien la imprimio. */
    @GetMapping("/despachos/{id}/pdf")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','ALMACEN')")
    public ResponseEntity<byte[]> ordenDespacho(@PathVariable Integer id) {
        UsuarioAutenticado u = UsuarioActual.obtener();
        DespachoService.DespachoDetalle d = despachos.detalle(id);
        String rol = switch (u.rol()) {
            case "ADMINISTRADOR" -> "Administrador";
            case "ASESOR" -> "Asesor comercial";
            case "ALMACEN" -> "Almacén";
            default -> u.rol();
        };
        byte[] pdf = pdfDespacho.generar(d, u.nombre() + " (" + rol + ")",
            java.time.LocalDateTime.now(java.time.ZoneId.of("America/La_Paz")));
        despachos.registrarImpresion(id, d.nroPedido(), u);
        return ResponseEntity.ok()
            .contentType(org.springframework.http.MediaType.APPLICATION_PDF)
            .header(org.springframework.http.HttpHeaders.CONTENT_DISPOSITION,
                org.springframework.http.ContentDisposition.inline()
                    .filename("orden-despacho-" + d.nroPedido() + ".pdf").build().toString())
            .body(pdf);
    }

    /** Programar y reprogramar: administrador y asesor. El almacen solo registra la salida y la entrega. */
    @PostMapping("/despachos")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public ResponseEntity<DespachoFila> programar(@Valid @RequestBody DespachoSolicitud s) {
        return ResponseEntity.status(HttpStatus.CREATED).body(despachos.programar(s.idPedido(), s.fechaProgramada(),
            s.destino(), s.vehiculo(), s.observacion(), UsuarioActual.obtener()));
    }

    @PutMapping("/despachos/{id}")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR')")
    public DespachoFila reprogramar(@PathVariable Integer id, @Valid @RequestBody DespachoCambio c) {
        return despachos.reprogramar(id, c.fechaProgramada(), c.destino(), c.vehiculo(), c.observacion(),
            UsuarioActual.obtener());
    }

    @PatchMapping("/despachos/{id}/estado")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR','ASESOR','ALMACEN')")
    public DespachoFila cambiarEstadoDespacho(@PathVariable Integer id, @Valid @RequestBody EstadoDespacho e) {
        return despachos.cambiarEstado(id, e.estado(), UsuarioActual.obtener());
    }
}
