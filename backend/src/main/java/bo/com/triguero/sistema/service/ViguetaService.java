package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import bo.com.triguero.sistema.dto.CatalogoDtos.ClienteResumen;
import bo.com.triguero.sistema.dto.ViguetaDtos.ComplementoActualizar;
import bo.com.triguero.sistema.dto.ViguetaDtos.ComplementoDto;
import bo.com.triguero.sistema.dto.ViguetaDtos.EmpresaActualizar;
import bo.com.triguero.sistema.dto.ViguetaDtos.EmpresaDto;
import bo.com.triguero.sistema.dto.ViguetaDtos.ItemBloque;
import bo.com.triguero.sistema.dto.ViguetaDtos.ItemResultado;
import bo.com.triguero.sistema.dto.ViguetaDtos.ItemVigueta;
import bo.com.triguero.sistema.dto.ViguetaDtos.SerieActualizar;
import bo.com.triguero.sistema.dto.ViguetaDtos.SerieDto;
import bo.com.triguero.sistema.dto.ViguetaDtos.SerieNueva;
import bo.com.triguero.sistema.dto.ViguetaDtos.TramoResultado;
import bo.com.triguero.sistema.dto.ViguetaDtos.ViguetaCalculo;
import bo.com.triguero.sistema.dto.ViguetaDtos.ViguetaDetalle;
import bo.com.triguero.sistema.dto.ViguetaDtos.ViguetaSolicitud;
import bo.com.triguero.sistema.entity.Cliente;
import bo.com.triguero.sistema.entity.Cotizacion;
import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.repository.ClienteRepository;
import bo.com.triguero.sistema.repository.CotizacionRepository;
import bo.com.triguero.sistema.repository.UsuarioRepository;
import bo.com.triguero.sistema.security.UsuarioAutenticado;
import bo.com.triguero.sistema.service.CalculadoraVigueta.Entrada;
import bo.com.triguero.sistema.service.CalculadoraVigueta.Item;
import bo.com.triguero.sistema.service.CalculadoraVigueta.Resultado;

@Service
public class ViguetaService {

    public static final String ADMIN = "ADMINISTRADOR";
    private static final String SOLO_ADMIN = "Solo el administrador puede modificar precios, descuentos o costos";

    private final JdbcTemplate jdbc;
    private final CotizacionRepository cotizaciones;
    private final ClienteRepository clientes;
    private final UsuarioRepository usuarios;
    private final BitacoraService bitacora;
    private final ObjectMapper json;
    private final Transporte transporteServicio;

    /** Recargo de los vendedores sobre el precio regular de las viguetas. */
    public static final BigDecimal RECARGO_VENDEDOR = new BigDecimal("0.05");

    public ViguetaService(JdbcTemplate jdbc, CotizacionRepository cotizaciones, ClienteRepository clientes,
                          UsuarioRepository usuarios, BitacoraService bitacora, ObjectMapper json,
                          Transporte transporteServicio) {
        this.jdbc = jdbc;
        this.cotizaciones = cotizaciones;
        this.clientes = clientes;
        this.usuarios = usuarios;
        this.bitacora = bitacora;
        this.json = json;
        this.transporteServicio = transporteServicio;
    }

    /** Precio por metro para quien cotiza: el vendedor opera con +5 % sobre el precio regular. */
    static BigDecimal precioMetroPara(BigDecimal regular, UsuarioAutenticado u) {
        if (regular == null || !bo.com.triguero.sistema.security.Roles.esVendedor(u)) {
            return regular;
        }
        return regular.multiply(BigDecimal.ONE.add(RECARGO_VENDEDOR)).setScale(2, java.math.RoundingMode.HALF_UP);
    }

    static boolean esAdmin(UsuarioAutenticado u) {
        return u != null && ADMIN.equals(u.rol());
    }

    /* =========================== catalogo =========================== */

    private record Empresa(Integer id, String nombre, BigDecimal descVig, BigDecimal m3, BigDecimal descPla) {
    }

    @Transactional(readOnly = true)
    public List<EmpresaDto> catalogo(UsuarioAutenticado u) {
        BigDecimal recargo = bo.com.triguero.sistema.security.Roles.esVendedor(u) ? RECARGO_VENDEDOR : BigDecimal.ZERO;
        Map<Integer, List<SerieDto>> series = new HashMap<>();
        jdbc.query("""
                SELECT id_serie, id_empresa, serie, precio_metro, aceros, rango_min, rango_max
                  FROM triguero.serie_vigueta WHERE activo ORDER BY id_empresa, serie
                """, rs -> {
            series.computeIfAbsent(rs.getInt(2), k -> new ArrayList<>())
                .add(new SerieDto(rs.getInt(1), rs.getString(3), precioMetroPara(rs.getBigDecimal(4), u),
                    (Short) rs.getObject(5, Short.class), rs.getBigDecimal(6), rs.getBigDecimal(7)));
        });
        Map<Integer, List<ComplementoDto>> complementos = new HashMap<>();
        jdbc.query("""
                SELECT id_complemento, id_empresa, nombre, precio_m3, descuento
                  FROM triguero.complemento_prefabricado WHERE activo ORDER BY id_empresa, precio_m3, nombre
                """, rs -> {
            complementos.computeIfAbsent(rs.getInt(2), k -> new ArrayList<>())
                .add(new ComplementoDto(rs.getInt(1), rs.getString(3), rs.getBigDecimal(4), rs.getBigDecimal(5)));
        });
        return jdbc.query("""
                SELECT id_empresa, nombre, descuento_vigueta, precio_m3_plastoformo, descuento_plastoformo
                  FROM triguero.empresa_prefabricado WHERE activo ORDER BY id_empresa
                """,
            (rs, i) -> new EmpresaDto(rs.getInt(1), rs.getString(2), rs.getBigDecimal(3), rs.getBigDecimal(4),
                rs.getBigDecimal(5), series.getOrDefault(rs.getInt(1), List.of()),
                complementos.getOrDefault(rs.getInt(1), List.of()), recargo));
    }

    /** Complementos activos de una empresa, por id. */
    private Map<Integer, ComplementoDto> complementosDe(Integer idEmpresa) {
        Map<Integer, ComplementoDto> r = new HashMap<>();
        jdbc.query("""
                SELECT id_complemento, nombre, precio_m3, descuento
                  FROM triguero.complemento_prefabricado WHERE id_empresa = ? AND activo
                """, rs -> {
            r.put(rs.getInt(1), new ComplementoDto(rs.getInt(1), rs.getString(2), rs.getBigDecimal(3),
                rs.getBigDecimal(4)));
        }, idEmpresa);
        return r;
    }

    @Transactional
    public void actualizarComplemento(Integer id, ComplementoActualizar a, UsuarioAutenticado autor) {
        List<Map<String, Object>> ant = jdbc.queryForList(
            "SELECT precio_m3, descuento FROM triguero.complemento_prefabricado WHERE id_complemento = ?", id);
        if (ant.isEmpty()) {
            throw NegocioException.noEncontrado("Complemento");
        }
        jdbc.update("UPDATE triguero.complemento_prefabricado SET precio_m3 = ?, descuento = ? WHERE id_complemento = ?",
            a.precioM3(), a.descuento(), id);
        bitacora.registrar(autor.id(), "MODIFICAR", "complemento_prefabricado", id.longValue(), Map.of(
            "anterior", Map.of("precioM3", ant.get(0).get("precio_m3"), "descuento", ant.get(0).get("descuento")),
            "nuevo", Map.of("precioM3", a.precioM3(), "descuento", a.descuento())));
    }

    private Empresa empresa(Integer id) {
        List<Empresa> r = jdbc.query("""
                SELECT id_empresa, nombre, descuento_vigueta, precio_m3_plastoformo, descuento_plastoformo
                  FROM triguero.empresa_prefabricado WHERE id_empresa = ? AND activo
                """,
            (rs, i) -> new Empresa(rs.getInt(1), rs.getString(2), rs.getBigDecimal(3), rs.getBigDecimal(4),
                rs.getBigDecimal(5)), id);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Empresa");
        }
        return r.get(0);
    }

    @Transactional
    public void actualizarEmpresa(Integer id, EmpresaActualizar a, UsuarioAutenticado autor) {
        Empresa e = empresa(id);
        jdbc.update("""
            UPDATE triguero.empresa_prefabricado
               SET descuento_vigueta = ?, precio_m3_plastoformo = ?, descuento_plastoformo = ?
             WHERE id_empresa = ?
            """, a.descuentoVigueta(), a.precioM3Plastoformo(), a.descuentoPlastoformo(), id);
        bitacora.registrar(autor.id(), "MODIFICAR", "empresa_prefabricado", id.longValue(), Map.of(
            "anterior", Map.of("descuentoVigueta", e.descVig(), "precioM3", e.m3(), "descuentoPlastoformo", e.descPla()),
            "nuevo", Map.of("descuentoVigueta", a.descuentoVigueta(), "precioM3", a.precioM3Plastoformo(),
                "descuentoPlastoformo", a.descuentoPlastoformo())));
    }

    @Transactional
    public void actualizarSerie(Integer id, SerieActualizar a, UsuarioAutenticado autor) {
        List<BigDecimal> ant = jdbc.queryForList(
            "SELECT precio_metro FROM triguero.serie_vigueta WHERE id_serie = ?", BigDecimal.class, id);
        if (ant.isEmpty()) {
            throw NegocioException.noEncontrado("Serie");
        }
        jdbc.update("UPDATE triguero.serie_vigueta SET precio_metro = ?, aceros = COALESCE(?, aceros) WHERE id_serie = ?",
            a.precioMetro(), a.aceros(), id);
        bitacora.registrar(autor.id(), "MODIFICAR", "serie_vigueta", id.longValue(),
            Map.of("precioAnterior", ant.get(0), "precioNuevo", a.precioMetro()));
    }

    @Transactional
    public SerieDto crearSerie(SerieNueva n, UsuarioAutenticado autor) {
        empresa(n.idEmpresa());
        String serie = n.serie().trim().toUpperCase();
        Integer existe = jdbc.queryForObject(
            "SELECT COUNT(*) FROM triguero.serie_vigueta WHERE id_empresa = ? AND serie = ?", Integer.class,
            n.idEmpresa(), serie);
        if (existe != null && existe > 0) {
            throw NegocioException.conflicto("La serie " + serie + " ya existe para esa empresa");
        }
        Integer id = jdbc.queryForObject("""
            INSERT INTO triguero.serie_vigueta (id_empresa, serie, precio_metro, aceros)
            VALUES (?, ?, ?, ?) RETURNING id_serie
            """, Integer.class, n.idEmpresa(), serie, n.precioMetro(), n.aceros());
        bitacora.registrar(autor.id(), "CREAR", "serie_vigueta", id.longValue(),
            Map.of("serie", serie, "precioMetro", n.precioMetro()));
        return new SerieDto(id, serie, n.precioMetro(), n.aceros(), null, null);
    }

    /* =========================== calculo =========================== */

    /** Datos resueltos de una solicitud: precios de catalogo o ajustados por el administrador. */
    private record Preparado(Empresa empVig, Empresa empPla, BigDecimal descVig, BigDecimal descPla, BigDecimal m3,
                             BigDecimal costoOverol, int overoles, BigDecimal grua, BigDecimal otros,
                             List<TramoResultado> tramos, BigDecimal transporte, Resultado resultado,
                             List<String> complementos) {
    }

    private static BigDecimal cero(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }

    /** Si el valor enviado difiere del de catalogo, solo el administrador puede usarlo. */
    private static BigDecimal ajuste(BigDecimal enviado, BigDecimal catalogo, boolean admin) {
        if (enviado == null || (catalogo != null && enviado.compareTo(catalogo) == 0)) {
            return catalogo;
        }
        if (!admin) {
            throw new NegocioException(HttpStatus.FORBIDDEN, SOLO_ADMIN);
        }
        return enviado;
    }

    private Preparado preparar(ViguetaSolicitud s, UsuarioAutenticado u) {
        boolean admin = esAdmin(u);
        List<ItemVigueta> vigs = s.viguetas() == null ? List.of() : s.viguetas();
        List<ItemBloque> plas = s.plastoformos() == null ? List.of() : s.plastoformos();
        List<ItemBloque> cass = s.casetones() == null ? List.of() : s.casetones();

        Empresa empVig = null;
        BigDecimal descVig = BigDecimal.ZERO;
        Map<String, BigDecimal> precios = new HashMap<>();
        Map<String, Short> aceros = new HashMap<>();
        if (!vigs.isEmpty()) {
            if (s.idEmpresaVigueta() == null) {
                throw NegocioException.invalido("Seleccione la empresa de las viguetas");
            }
            empVig = empresa(s.idEmpresaVigueta());
            descVig = ajuste(s.descuentoVigueta(), empVig.descVig(), admin);
            jdbc.query("SELECT serie, precio_metro, aceros FROM triguero.serie_vigueta WHERE id_empresa = ? AND activo",
                rs -> {
                    precios.put(rs.getString(1), precioMetroPara(rs.getBigDecimal(2), u));
                    aceros.put(rs.getString(1), (Short) rs.getObject(3, Short.class));
                }, empVig.id());
        }
        Empresa empPla = null;
        BigDecimal descPla = BigDecimal.ZERO;
        BigDecimal m3 = BigDecimal.ZERO;
        Map<Integer, ComplementoDto> tipos = Map.of();
        if (!plas.isEmpty() || !cass.isEmpty()) {
            if (s.idEmpresaPlastoformo() == null) {
                throw NegocioException.invalido("Seleccione la empresa del plastoformo y casetones");
            }
            empPla = empresa(s.idEmpresaPlastoformo());
            descPla = ajuste(s.descuentoPlastoformo(), empPla.descPla(), admin);
            m3 = ajuste(s.precioM3(), empPla.m3(), admin);
            tipos = complementosDe(empPla.id());
            boolean usaGeneral = java.util.stream.Stream.concat(plas.stream(), cass.stream())
                .anyMatch(b -> b.idComplemento() == null);
            if (usaGeneral && m3.signum() <= 0) {
                throw NegocioException.conflicto(empPla.nombre() + " no tiene precio por m3 de plastoformo");
            }
        }

        List<Entrada> entradas = new ArrayList<>();
        List<String> nombresComplemento = new ArrayList<>();
        int n = 0;
        for (ItemVigueta v : vigs) {
            n++;
            String serie = v.serie().trim().toUpperCase();
            BigDecimal precio = precios.get(serie);
            if (precio == null) {
                throw NegocioException.invalido("Vigueta " + n + ": la serie " + serie + " no existe para "
                    + empVig.nombre());
            }
            precio = ajuste(v.precioMetro(), precio, admin);
            entradas.add(new Entrada(CalculadoraVigueta.VIGUETA, serie, v.cantidad(), v.medida(), null, null, null,
                precio, descVig, aceros.get(serie)));
            nombresComplemento.add(null);
        }
        for (ItemBloque b : plas) {
            agregarBloque(entradas, nombresComplemento, CalculadoraVigueta.PLASTOFORMO, b, tipos, empPla, m3, descPla);
        }
        for (ItemBloque b : cass) {
            agregarBloque(entradas, nombresComplemento, CalculadoraVigueta.CASETON, b, tipos, empPla, m3, descPla);
        }
        if (entradas.isEmpty()) {
            throw NegocioException.invalido("Agregue al menos una vigueta, plastoformo o caseton");
        }

        // Transporte (ida y vuelta) y gastos.
        Transporte.Resuelto tr = transporteServicio.resolver(s.transporte(), u);
        List<TramoResultado> tramos = tr.tramos();
        BigDecimal transporte = tr.total();
        BigDecimal costoOverol = ajuste(s.costoOverol(), CalculadoraVigueta.COSTO_OVEROL, admin);
        int overoles = s.cantidadOveroles() == null ? 0 : s.cantidadOveroles();
        BigDecimal grua = CalculadoraVigueta.m2(cero(s.costoGrua()));
        BigDecimal otros = CalculadoraVigueta.m2(cero(s.otrosGastos()));
        BigDecimal gastos = transporte.add(costoOverol.multiply(BigDecimal.valueOf(overoles))).add(grua).add(otros);

        Resultado r = CalculadoraVigueta.calcular(entradas, gastos);
        return new Preparado(empVig, empPla, descVig, descPla, m3, costoOverol, overoles, grua, otros, tramos,
            transporte, r, nombresComplemento);
    }

    /**
     * Plastoformo o caseton: con tipo de complemento usa su precio por m3 y su
     * descuento; sin tipo, el precio general de la empresa (ajustable por el administrador).
     */
    private static void agregarBloque(List<Entrada> entradas, List<String> nombres, String tipo, ItemBloque b,
                                      Map<Integer, ComplementoDto> tipos, Empresa emp, BigDecimal m3,
                                      BigDecimal descPla) {
        BigDecimal precio = m3;
        BigDecimal desc = descPla;
        String nombre = null;
        if (b.idComplemento() != null) {
            ComplementoDto c = tipos.get(b.idComplemento());
            if (c == null) {
                throw NegocioException.invalido("El tipo de complemento no existe para " + emp.nombre());
            }
            precio = c.precioM3();
            desc = c.descuento();
            nombre = c.nombre();
        }
        entradas.add(new Entrada(tipo, null, b.cantidad(), null, b.alto(), b.ancho(), b.largo(), precio, desc, null));
        nombres.add(nombre);
    }

    private static ViguetaCalculo aDto(Preparado p, boolean admin) {
        List<ItemResultado> items = new ArrayList<>();
        List<Item> lista = p.resultado().items();
        for (int k = 0; k < lista.size(); k++) {
            Item i = lista.get(k);
            Entrada e = i.entrada();
            items.add(new ItemResultado(e.tipo(), e.serie(), e.cantidad(), e.medida(), e.alto(), e.ancho(), e.largo(),
                i.metros(), i.precioUnitario(), i.subtotalLista(), admin ? e.descuento() : null,
                admin ? i.subtotalFabrica() : null, i.participacion(), i.incremento(), i.subtotalFinal(),
                i.precioUnitarioFinal(), e.aceros(), p.complementos().get(k)));
        }
        Resultado r = p.resultado();
        BigDecimal costoOveroles = CalculadoraVigueta.m2(p.costoOverol().multiply(BigDecimal.valueOf(p.overoles())));
        return new ViguetaCalculo(items, p.tramos(), admin ? p.descVig() : null, admin ? p.descPla() : null, p.m3(),
            p.costoOverol(), r.precioLista(), p.transporte(), p.overoles(), costoOveroles, p.grua(), p.otros(),
            r.totalGastos(), r.precioFinal(), admin ? r.precioFabrica() : null, admin ? r.adelantoFabrica() : null,
            admin ? r.ganancia() : null);
    }

    @Transactional(readOnly = true)
    public ViguetaCalculo calcular(ViguetaSolicitud s, UsuarioAutenticado u) {
        try {
            return aDto(preparar(s, u), esAdmin(u));
        } catch (IllegalArgumentException e) {
            throw NegocioException.invalido(e.getMessage());
        }
    }

    /* =========================== guardar =========================== */

    @Transactional
    public ViguetaDetalle crear(ViguetaSolicitud s, UsuarioAutenticado autor) {
        Preparado p = prepararSeguro(s, autor);
        Cotizacion c = new Cotizacion();
        c.setTipo("VIGUETAS");
        c.setUsuario(usuarios.getReferenceById(autor.id()));
        cabecera(c, s, p);
        Long sec = jdbc.queryForObject("SELECT nextval('triguero.seq_nro_cotizacion')", Long.class);
        c.setNroCotizacion(String.format("COT-%d-%06d", CotizacionService.hoy().getYear(), sec));
        c = cotizaciones.saveAndFlush(c);
        persistir(c.getId(), s, p, true);

        Map<String, Object> det = new LinkedHashMap<>();
        det.put("nro", c.getNroCotizacion());
        det.put("tipo", "VIGUETAS");
        det.put("total", p.resultado().precioFinal());
        bitacora.registrar(autor.id(), "CREAR", "cotizacion", c.getId().longValue(), det);
        return obtener(c.getId(), autor);
    }

    /**
     * Modifica una cotizacion de viguetas PENDIENTE o VENCIDA: conserva el numero,
     * recalcula con los precios actuales del catalogo y la emite de nuevo por 24 horas.
     */
    @Transactional
    public ViguetaDetalle modificar(Integer id, ViguetaSolicitud s, UsuarioAutenticado autor) {
        cotizaciones.marcarVencidas(CotizacionService.limiteVigencia());
        Cotizacion c = cotizaciones.findById(id).orElseThrow(() -> NegocioException.noEncontrado("Cotizacion"));
        CotizacionService.verificarAcceso(c.getUsuario().getId(), autor);
        if (!"VIGUETAS".equals(c.getTipo())) {
            throw NegocioException.invalido("Esta cotizacion no es de viguetas");
        }
        if (!Cotizacion.PENDIENTE.equals(c.getEstado()) && !Cotizacion.VENCIDA.equals(c.getEstado())) {
            throw NegocioException.conflicto("La cotizacion esta " + c.getEstado()
                + "; solo se modifican cotizaciones PENDIENTES o VENCIDAS");
        }
        BigDecimal anterior = c.getTotal();
        String estadoAnterior = c.getEstado();
        Preparado p = prepararSeguro(s, autor);
        cabecera(c, s, p);
        cotizaciones.saveAndFlush(c);
        jdbc.update("DELETE FROM triguero.detalle_cotizacion_vigueta WHERE id_cotizacion = ?", id);
        jdbc.update("DELETE FROM triguero.cotizacion_vigueta WHERE id_cotizacion = ?", id);
        persistir(id, s, p, false);

        Map<String, Object> det = new LinkedHashMap<>();
        det.put("accion", "MODIFICAR_COTIZACION");
        det.put("estadoAnterior", estadoAnterior);
        det.put("totalAnterior", anterior);
        det.put("totalNuevo", p.resultado().precioFinal());
        bitacora.registrar(autor.id(), "MODIFICAR", "cotizacion", id.longValue(), det);
        return obtener(id, autor);
    }

    private Preparado prepararSeguro(ViguetaSolicitud s, UsuarioAutenticado autor) {
        try {
            return preparar(s, autor);
        } catch (IllegalArgumentException e) {
            throw NegocioException.invalido(e.getMessage());
        }
    }

    /** Cliente, emision (vigencia de 24 horas), estado y total. */
    private void cabecera(Cotizacion c, ViguetaSolicitud s, Preparado p) {
        Cliente cliente = null;
        if (s.idCliente() != null) {
            cliente = clientes.findById(s.idCliente()).filter(Cliente::isActivo)
                .orElseThrow(() -> NegocioException.noEncontrado("Cliente"));
        }
        LocalDateTime emision = CotizacionService.ahora();
        c.setCliente(cliente);
        c.setFecha(emision);
        c.setFechaValidez(CotizacionService.validaHasta(emision).toLocalDate());
        c.setEstado(Cotizacion.PENDIENTE);
        c.setTotal(p.resultado().precioFinal());
    }

    private void persistir(Integer idCotizacion, ViguetaSolicitud s, Preparado p, boolean nueva) {
        Resultado r = p.resultado();
        String tramosJson;
        try {
            tramosJson = json.writeValueAsString(p.tramos());
        } catch (JsonProcessingException e) {
            tramosJson = "[]";
        }
        jdbc.update("""
            INSERT INTO triguero.cotizacion_vigueta
                (id_cotizacion, id_empresa_vigueta, id_empresa_plastoformo, descuento_vigueta, descuento_plastoformo,
                 precio_m3, precio_lista, precio_fabrica, adelanto_fabrica, costo_transporte, detalle_transporte,
                 cantidad_overoles, costo_overol, costo_grua, otros_gastos, ganancia_estimada, observacion)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?)
            """, idCotizacion, p.empVig() == null ? null : p.empVig().id(),
            p.empPla() == null ? null : p.empPla().id(), p.descVig(), p.descPla(), p.m3(), r.precioLista(),
            r.precioFabrica(), r.adelantoFabrica(), p.transporte(), tramosJson, p.overoles(), p.costoOverol(),
            p.grua(), p.otros(), r.ganancia(),
            s.observacion() == null || s.observacion().isBlank() ? null : s.observacion().trim());

        for (int k = 0; k < r.items().size(); k++) {
            Item i = r.items().get(k);
            Entrada e = i.entrada();
            jdbc.update("""
                INSERT INTO triguero.detalle_cotizacion_vigueta
                    (id_cotizacion, tipo_item, serie, cantidad, medida, alto, ancho, largo, metros_lineales,
                     precio_unitario, subtotal_lista, descuento, subtotal_fabrica, incremento, subtotal_final,
                     precio_unitario_final, aceros, complemento)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, idCotizacion, e.tipo(), e.serie(), e.cantidad(), e.medida(), e.alto(), e.ancho(), e.largo(),
                i.metros(), i.precioUnitario(), i.subtotalLista(), e.descuento(), i.subtotalFabrica(), i.incremento(),
                i.subtotalFinal(), i.precioUnitarioFinal(), e.aceros(), p.complementos().get(k));
        }
    }

    /* =========================== consulta =========================== */

    @Transactional
    public ViguetaDetalle obtener(Integer id, UsuarioAutenticado u) {
        cotizaciones.marcarVencidas(CotizacionService.limiteVigencia());
        boolean admin = esAdmin(u);
        List<ViguetaDetalle> cab = jdbc.query("""
            SELECT c.id_cotizacion, c.nro_cotizacion, c.fecha, c.fecha_validez, c.estado, c.id_usuario,
                   cl.id_cliente, cl.tipo_cliente, cl.nombre, cl.ci_nit, cl.telefono, cl.destino_habitual,
                   us.nombre_completo, cv.id_empresa_vigueta, ev.nombre, cv.id_empresa_plastoformo, ep.nombre,
                   cv.observacion, cv.descuento_vigueta, cv.descuento_plastoformo, cv.precio_m3, cv.costo_overol,
                   cv.cantidad_overoles, cv.costo_transporte, cv.costo_grua, cv.otros_gastos, cv.precio_lista,
                   cv.precio_fabrica, cv.adelanto_fabrica, cv.ganancia_estimada, cv.detalle_transporte::text, c.total
              FROM triguero.cotizacion c
              JOIN triguero.cotizacion_vigueta cv ON cv.id_cotizacion = c.id_cotizacion
              JOIN triguero.usuario us ON us.id_usuario = c.id_usuario
              LEFT JOIN triguero.cliente cl ON cl.id_cliente = c.id_cliente
              LEFT JOIN triguero.empresa_prefabricado ev ON ev.id_empresa = cv.id_empresa_vigueta
              LEFT JOIN triguero.empresa_prefabricado ep ON ep.id_empresa = cv.id_empresa_plastoformo
             WHERE c.id_cotizacion = ?
            """, (rs, i) -> {
            ClienteResumen cliente = rs.getObject(7) == null ? null : new ClienteResumen(rs.getInt(7), rs.getString(8),
                rs.getString(9), rs.getString(10), rs.getString(11), rs.getString(12));
            List<TramoResultado> tramos;
            try {
                String t = rs.getString(31);
                tramos = t == null ? List.of() : json.readValue(t, new TypeReference<List<TramoResultado>>() {
                });
            } catch (JsonProcessingException e) {
                tramos = List.of();
            }
            int overoles = rs.getInt(23);
            BigDecimal costoOverol = rs.getBigDecimal(22);
            BigDecimal transporte = rs.getBigDecimal(24);
            BigDecimal grua = rs.getBigDecimal(25);
            BigDecimal otros = rs.getBigDecimal(26);
            BigDecimal costoOveroles = CalculadoraVigueta.m2(costoOverol.multiply(BigDecimal.valueOf(overoles)));
            BigDecimal gastos = transporte.add(costoOveroles).add(grua).add(otros);
            ViguetaCalculo calc = new ViguetaCalculo(new ArrayList<ItemResultado>(), tramos,
                admin ? rs.getBigDecimal(19) : null, admin ? rs.getBigDecimal(20) : null, rs.getBigDecimal(21),
                costoOverol, rs.getBigDecimal(27), transporte, overoles, costoOveroles, grua, otros, gastos,
                rs.getBigDecimal(32),
                admin ? rs.getBigDecimal(28) : null, admin ? rs.getBigDecimal(29) : null,
                admin ? rs.getBigDecimal(30) : null);
            CotizacionService.verificarAcceso(rs.getInt(6), u);
            LocalDateTime emision = rs.getObject(3, LocalDateTime.class);
            return new ViguetaDetalle(rs.getInt(1), rs.getString(2), emision,
                rs.getObject(4, LocalDate.class), CotizacionService.validaHasta(emision), rs.getString(5), cliente, rs.getString(13),
                (Integer) rs.getObject(14), rs.getString(15), (Integer) rs.getObject(16), rs.getString(17),
                rs.getString(18), calc);
        }, id);
        if (cab.isEmpty()) {
            throw NegocioException.noEncontrado("Cotizacion de viguetas");
        }
        ViguetaDetalle d = cab.get(0);
        List<ItemResultado> items = jdbc.query("""
            SELECT tipo_item, serie, cantidad, medida, alto, ancho, largo, metros_lineales, precio_unitario,
                   subtotal_lista, descuento, subtotal_fabrica, incremento, subtotal_final, precio_unitario_final,
                   aceros, complemento
              FROM triguero.detalle_cotizacion_vigueta WHERE id_cotizacion = ?
             ORDER BY CASE tipo_item WHEN 'VIGUETA' THEN 1 WHEN 'PLASTOFORMO' THEN 2 ELSE 3 END, id_detalle
            """, (rs, i) -> new ItemResultado(rs.getString(1), rs.getString(2), rs.getBigDecimal(3),
            rs.getBigDecimal(4), rs.getBigDecimal(5), rs.getBigDecimal(6), rs.getBigDecimal(7), rs.getBigDecimal(8),
            rs.getBigDecimal(9), rs.getBigDecimal(10), admin ? rs.getBigDecimal(11) : null,
            admin ? rs.getBigDecimal(12) : null, null, rs.getBigDecimal(13), rs.getBigDecimal(14),
            rs.getBigDecimal(15), (Short) rs.getObject(16, Short.class), rs.getString(17)), id);
        BigDecimal lista = items.stream().map(ItemResultado::subtotalLista).reduce(BigDecimal.ZERO, BigDecimal::add);
        List<ItemResultado> conParticipacion = items.stream().map(it -> new ItemResultado(it.tipo(), it.serie(),
            it.cantidad(), it.medida(), it.alto(), it.ancho(), it.largo(), it.metrosLineales(), it.precioUnitario(),
            it.subtotalLista(), it.descuento(), it.subtotalFabrica(),
            lista.signum() == 0 ? BigDecimal.ZERO
                : it.subtotalLista().multiply(new BigDecimal("100")).divide(lista, 2, java.math.RoundingMode.HALF_UP),
            it.incremento(), it.subtotalFinal(), it.precioUnitarioFinal(), it.aceros(), it.complemento())).toList();
        d.calculo().items().addAll(conParticipacion);
        return d;
    }
}
