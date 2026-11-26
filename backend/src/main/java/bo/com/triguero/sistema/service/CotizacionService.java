package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.JdbcTemplate;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import bo.com.triguero.sistema.dto.ViguetaDtos.TramoResultado;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.dto.CatalogoDtos.ClienteResumen;
import bo.com.triguero.sistema.dto.CotizacionDtos.CotizacionDetalle;
import bo.com.triguero.sistema.dto.CotizacionDtos.CotizacionFila;
import bo.com.triguero.sistema.dto.CotizacionDtos.CotizacionSolicitud;
import bo.com.triguero.sistema.dto.CotizacionDtos.LineaDetalle;
import bo.com.triguero.sistema.dto.CotizacionDtos.LineaSolicitud;
import bo.com.triguero.sistema.dto.CotizacionDtos.Pagina;
import bo.com.triguero.sistema.entity.Cliente;
import bo.com.triguero.sistema.entity.Cotizacion;
import bo.com.triguero.sistema.entity.DetalleCotizacion;
import bo.com.triguero.sistema.entity.Producto;
import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.repository.ClienteRepository;
import bo.com.triguero.sistema.repository.CotizacionRepository;
import bo.com.triguero.sistema.repository.ProductoRepository;
import bo.com.triguero.sistema.repository.UsuarioRepository;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/** Caso de uso CU09: elaborar cotizacion (reglas RN-12 y RN-13). */
@Service
public class CotizacionService {

    public static final ZoneId ZONA = ZoneId.of("America/La_Paz");
    /** RN-13: validez por defecto de tres dias. */
    public static final int DIAS_VALIDEZ = 3;
    /** Limite superior de la validez para no congelar precios frente al tipo de cambio. */
    public static final int DIAS_VALIDEZ_MAX = 30;

    private static final Set<String> ESTADOS = Set.of(
        Cotizacion.PENDIENTE, Cotizacion.ACEPTADA, Cotizacion.RECHAZADA, Cotizacion.VENCIDA, Cotizacion.CONVERTIDA);

    private final CotizacionRepository cotizaciones;
    private final ProductoRepository productos;
    private final ClienteRepository clientes;
    private final UsuarioRepository usuarios;
    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;
    private final ObjectMapper json;

    public CotizacionService(CotizacionRepository cotizaciones, ProductoRepository productos,
                             ClienteRepository clientes, UsuarioRepository usuarios, JdbcTemplate jdbc,
                             BitacoraService bitacora, ObjectMapper json) {
        this.cotizaciones = cotizaciones;
        this.productos = productos;
        this.clientes = clientes;
        this.usuarios = usuarios;
        this.jdbc = jdbc;
        this.bitacora = bitacora;
        this.json = json;
    }

    static LocalDate hoy() {
        return LocalDate.now(ZONA);
    }

    /* ------------------------------------------------------------------ */

    @Transactional
    public CotizacionDetalle crear(CotizacionSolicitud s, UsuarioAutenticado autor) {
        LocalDate hoy = hoy();
        LocalDate validez = s.fechaValidez() == null ? hoy.plusDays(DIAS_VALIDEZ) : s.fechaValidez();
        if (validez.isBefore(hoy) || validez.isAfter(hoy.plusDays(DIAS_VALIDEZ_MAX))) {
            throw NegocioException.invalido(
                "La fecha de validez debe estar entre hoy y " + DIAS_VALIDEZ_MAX + " dias despues");
        }

        Cliente cliente = null;
        if (s.idCliente() != null) {
            cliente = clientes.findById(s.idCliente())
                .filter(Cliente::isActivo)
                .orElseThrow(() -> NegocioException.noEncontrado("Cliente"));
        }

        Map<Integer, Producto> porId = productos
            .conUnidad(s.lineas().stream().map(LineaSolicitud::idProducto).collect(Collectors.toSet()))
            .stream().collect(Collectors.toMap(Producto::getId, Function.identity()));

        Cotizacion c = new Cotizacion();
        c.setCliente(cliente);
        c.setUsuario(usuarios.getReferenceById(autor.id()));
        c.setFecha(LocalDateTime.now(ZONA));
        c.setFechaValidez(validez);
        c.setEstado(Cotizacion.PENDIENTE);

        BigDecimal total = BigDecimal.ZERO;
        int n = 0;
        for (LineaSolicitud l : s.lineas()) {
            n++;
            Producto p = porId.get(l.idProducto());
            if (p == null || !p.isActivo()) {
                throw NegocioException.invalido("Linea " + n + ": el producto no existe o esta inactivo");
            }
            if (p.getPrecioVenta() == null || p.getPrecioVenta().signum() <= 0) {
                throw NegocioException.conflicto("\"" + p.getNombre() + "\" no tiene precio vigente");
            }
            DetalleCotizacion d = new DetalleCotizacion();
            d.setProducto(p);
            d.setTipoMedida(l.tipoMedida());
            d.setPrecioUnitario(p.getPrecioVenta());

            if (CalculadoraCotizacion.porMedida(l.tipoMedida())) {
                if (!l.tipoMedida().equals(p.getTipoMedida()) || p.getRendimiento() == null) {
                    throw NegocioException.invalido("\"" + p.getNombre() + "\" no tiene rendimiento por "
                        + (CalculadoraCotizacion.M2.equals(l.tipoMedida()) ? "m2" : "metro lineal")
                        + "; ingrese la cantidad directamente");
                }
                if (l.medida() == null) {
                    throw NegocioException.invalido("Linea " + n + ": indique la medida solicitada");
                }
                d.setMedidaSolicitada(l.medida());
                d.setCantidad(CalculadoraCotizacion.cantidadPorMedida(l.medida(), p.getRendimiento()));
            } else {
                if (l.cantidad() == null) {
                    throw NegocioException.invalido("Linea " + n + ": indique la cantidad");
                }
                d.setCantidad(l.cantidad());
            }
            d.setSubtotal(CalculadoraCotizacion.subtotal(d.getCantidad(), d.getPrecioUnitario()));
            total = total.add(d.getSubtotal());
            c.agregar(d);
        }
        // Transporte opcional (monto manual o calculado por km): se suma al total.
        Transporte.Resuelto tr = Transporte.resolver(s.transporte());
        c.setCostoTransporte(tr.total());
        if (!tr.tramos().isEmpty()) {
            try {
                c.setDetalleTransporte(json.writeValueAsString(tr.tramos()));
            } catch (JsonProcessingException e) {
                throw new IllegalStateException(e);
            }
        }
        c.setTotal(total.add(tr.total()));

        Long sec = jdbc.queryForObject("SELECT nextval('triguero.seq_nro_cotizacion')", Long.class);
        c.setNroCotizacion(String.format("COT-%d-%06d", hoy.getYear(), sec));

        c = cotizaciones.save(c);
        bitacora.registrar(autor.id(), "CREAR", "cotizacion", c.getId().longValue(),
            Map.of("nro", c.getNroCotizacion(), "total", c.getTotal(), "transporte", tr.total()));
        return obtener(c.getId());
    }

    /* ------------------------------------------------------------------ */

    @Transactional
    public CotizacionDetalle obtener(Integer id) {
        cotizaciones.marcarVencidas(hoy());
        Cotizacion c = cotizaciones.conDetalle(id).orElseThrow(() -> NegocioException.noEncontrado("Cotizacion"));
        List<LineaDetalle> lineas = new ArrayList<>();
        BigDecimal subtotal = BigDecimal.ZERO;
        for (DetalleCotizacion d : c.getDetalles()) {
            Producto p = d.getProducto();
            lineas.add(new LineaDetalle(p.getId(), p.getCodigo(), p.getNombre(), p.getUnidad().getAbreviatura(),
                d.getTipoMedida(), d.getMedidaSolicitada(), d.getCantidad(), d.getPrecioUnitario(), d.getSubtotal()));
            subtotal = subtotal.add(d.getSubtotal());
        }
        List<TramoResultado> tramos = List.of();
        if (c.getDetalleTransporte() != null) {
            try {
                tramos = json.readValue(c.getDetalleTransporte(), new TypeReference<List<TramoResultado>>() {
                });
            } catch (JsonProcessingException e) {
                tramos = List.of();
            }
        }
        return new CotizacionDetalle(c.getId(), c.getNroCotizacion(), c.getTipo(), c.getFecha(), c.getFechaValidez(),
            c.getEstado(), c.getTotal(), c.getCliente() == null ? null : ClienteResumen.de(c.getCliente()),
            c.getUsuario().getNombreCompleto(), lineas, subtotal, c.getCostoTransporte(), tramos);
    }

    @Transactional
    public Pagina<CotizacionFila> listar(String estado, String tipo, String q, int pagina, int tamanio) {
        cotizaciones.marcarVencidas(hoy());
        int tam = Math.min(Math.max(tamanio, 1), 100);
        int pag = Math.max(pagina, 0);

        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> args = new ArrayList<>();
        if (estado != null && !estado.isBlank()) {
            if (!ESTADOS.contains(estado)) {
                throw NegocioException.invalido("Estado no valido: " + estado);
            }
            where.append(" AND c.estado = ?");
            args.add(estado);
        }
        if (tipo != null && !tipo.isBlank()) {
            if (!Set.of("GENERAL", "VIGUETAS").contains(tipo)) {
                throw NegocioException.invalido("Tipo no valido: " + tipo);
            }
            where.append(" AND c.tipo = ?");
            args.add(tipo);
        }
        if (q != null && !q.isBlank()) {
            where.append(" AND (lower(c.nro_cotizacion) LIKE ? OR lower(coalesce(cl.nombre, '')) LIKE ?)");
            String patron = "%" + q.trim().toLowerCase() + "%";
            args.add(patron);
            args.add(patron);
        }
        String base = """
             FROM triguero.cotizacion c
             LEFT JOIN triguero.cliente cl ON cl.id_cliente = c.id_cliente
             JOIN triguero.usuario u ON u.id_usuario = c.id_usuario
            """ + where;

        Long total = jdbc.queryForObject("SELECT COUNT(*)" + base, Long.class, args.toArray());

        List<Object> argsPagina = new ArrayList<>(args);
        argsPagina.add(tam);
        argsPagina.add((long) pag * tam);
        List<CotizacionFila> filas = jdbc.query("""
            SELECT c.id_cotizacion, c.nro_cotizacion, c.fecha, c.fecha_validez, c.estado, c.total,
                   cl.nombre, u.nombre_completo,
                   ((SELECT COUNT(*) FROM triguero.detalle_cotizacion d WHERE d.id_cotizacion = c.id_cotizacion)
                    + (SELECT COUNT(*) FROM triguero.detalle_cotizacion_vigueta v
                        WHERE v.id_cotizacion = c.id_cotizacion))::int,
                   c.tipo
            """ + base + " ORDER BY c.fecha DESC, c.id_cotizacion DESC LIMIT ? OFFSET ?",
            (rs, i) -> new CotizacionFila(rs.getInt(1), rs.getString(2), rs.getString(10),
                rs.getObject(3, LocalDateTime.class), rs.getObject(4, LocalDate.class), rs.getString(5),
                rs.getBigDecimal(6), rs.getString(7), rs.getString(8), rs.getInt(9)),
            argsPagina.toArray());
        return new Pagina<>(filas, total == null ? 0 : total, pag, tam);
    }

    /* ------------------------------------------------------------------ */

    /** Solo una cotizacion PENDIENTE y vigente puede aceptarse o rechazarse. */
    @Transactional
    public CotizacionDetalle cambiarEstado(Integer id, String nuevo, UsuarioAutenticado autor) {
        cotizaciones.marcarVencidas(hoy());
        Cotizacion c = cotizaciones.findById(id).orElseThrow(() -> NegocioException.noEncontrado("Cotizacion"));
        if (!Cotizacion.PENDIENTE.equals(c.getEstado())) {
            throw NegocioException.conflicto("La cotizacion esta " + c.getEstado()
                + "; solo una cotizacion PENDIENTE puede aceptarse o rechazarse");
        }
        String anterior = c.getEstado();
        c.setEstado(nuevo);
        bitacora.registrar(autor.id(), "MODIFICAR", "cotizacion", id.longValue(),
            Map.of("estadoAnterior", anterior, "estadoNuevo", nuevo));
        return obtener(id);
    }

    /** Tarea diaria: marca como vencidas las cotizaciones fuera de plazo (RN-13). */
    @Scheduled(cron = "0 5 0 * * *", zone = "America/La_Paz")
    @Transactional
    public void tareaVencimiento() {
        cotizaciones.marcarVencidas(hoy());
    }
}
