package bo.com.triguero.sistema.service;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.exception.NegocioException;

/**
 * Tipo de cambio (seccion 4.6): registro manual y lectura automatica del Tipo
 * de Cambio Oficial (TCO) publicado por el Banco Central de Bolivia en su portal.
 *
 * El BCB no ofrece un servicio documentado de consulta, por lo que se lee el
 * bloque "Tipo de cambio oficial" de su pagina principal:
 *   <article class="... is-tc-oficial"> ... <time datetime="AAAA-MM-DD"> ... <span class="bcb-tco-num">12,07</span>
 * Si la lectura falla, se conserva el registro manual como respaldo.
 */
@Service
public class TipoCambioService {

    private static final Logger LOG = LoggerFactory.getLogger(TipoCambioService.class);
    public static final String URL_BCB = "https://www.bcb.gob.bo/";
    private static final Set<String> TIPOS = Set.of("OFICIAL", "REFERENCIAL", "NEGOCIADO");
    private static final Pattern BLOQUE = Pattern.compile("class=\"[^\"]*\\bis-tc-oficial\\b[^\"]*\"");
    private static final Pattern FECHA = Pattern.compile("<time\\s+datetime=\"(\\d{4}-\\d{2}-\\d{2})\"");
    private static final Pattern VALOR = Pattern.compile("bcb-tco-num\"\\s*>\\s*([0-9]{1,3}(?:[.,][0-9]{1,4})?)\\s*<");

    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;
    private final HttpClient http = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(10))
        .followRedirects(HttpClient.Redirect.NORMAL)
        .build();

    public TipoCambioService(JdbcTemplate jdbc, BitacoraService bitacora) {
        this.jdbc = jdbc;
        this.bitacora = bitacora;
    }

    public record Registro(Integer id, LocalDate fecha, String tipo, BigDecimal valorCompra, BigDecimal valorVenta,
                           String fuente, String observacion, String usuario) {
    }

    public record LecturaBcb(LocalDate fecha, BigDecimal valor) {
    }

    public record ResultadoBcb(String estado, String mensaje, Registro registro) {
    }

    /* ----------------------------- consulta ----------------------------- */

    @Transactional(readOnly = true)
    public List<Registro> historial(LocalDate desde, LocalDate hasta, String tipo) {
        StringBuilder sql = new StringBuilder("""
            SELECT t.id_tipo_cambio, t.fecha, t.tipo, t.valor_compra, t.valor_venta, t.fuente, t.observacion,
                   u.nombre_completo
              FROM triguero.tipo_cambio t JOIN triguero.usuario u ON u.id_usuario = t.id_usuario
             WHERE t.fecha BETWEEN ? AND ?""");
        List<Object> args = new ArrayList<>(List.of(desde, hasta));
        if (tipo != null && !tipo.isBlank()) {
            if (!TIPOS.contains(tipo)) {
                throw NegocioException.invalido("Tipo no valido: " + tipo);
            }
            sql.append(" AND t.tipo = ?");
            args.add(tipo);
        }
        sql.append(" ORDER BY t.fecha DESC, t.id_tipo_cambio DESC");
        return jdbc.query(sql.toString(), (rs, i) -> new Registro(rs.getInt(1), rs.getObject(2, LocalDate.class),
            rs.getString(3), rs.getBigDecimal(4), rs.getBigDecimal(5), rs.getString(6), rs.getString(7),
            rs.getString(8)), args.toArray());
    }

    /* ----------------------------- registro ----------------------------- */

    /** Registro manual (RN-07: solo el administrador). Un OFICIAL por fecha: si existe, se actualiza. */
    @Transactional
    public Registro registrar(LocalDate fecha, String tipo, BigDecimal compra, BigDecimal venta, String fuente,
                              String observacion, Integer idUsuario) {
        if (!TIPOS.contains(tipo)) {
            throw NegocioException.invalido("Tipo no valido: " + tipo);
        }
        if (fecha.isAfter(CotizacionService.hoy())) {
            throw NegocioException.invalido("La fecha no puede ser futura");
        }
        if (compra.compareTo(venta) > 0) {
            throw NegocioException.invalido("El valor de compra no puede ser mayor que el de venta");
        }
        Integer id;
        List<Integer> existe = "OFICIAL".equals(tipo)
            ? jdbc.queryForList("SELECT id_tipo_cambio FROM triguero.tipo_cambio WHERE tipo = 'OFICIAL' AND fecha = ?",
                Integer.class, fecha)
            : List.of();
        if (!existe.isEmpty()) {
            id = existe.get(0);
            jdbc.update("""
                UPDATE triguero.tipo_cambio
                   SET valor_compra = ?, valor_venta = ?, fuente = ?, observacion = ?, id_usuario = ?
                 WHERE id_tipo_cambio = ?
                """, compra, venta, fuente.trim(), vacio(observacion), idUsuario, id);
        } else {
            id = jdbc.queryForObject("""
                INSERT INTO triguero.tipo_cambio (id_usuario, fecha, tipo, valor_compra, valor_venta, fuente, observacion)
                VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id_tipo_cambio
                """, Integer.class, idUsuario, fecha, tipo, compra, venta, fuente.trim(), vacio(observacion));
        }
        bitacora.registrar(idUsuario, existe.isEmpty() ? "CREAR" : "MODIFICAR", "tipo_cambio", id.longValue(),
            Map.of("fecha", fecha.toString(), "tipo", tipo, "compra", compra, "venta", venta, "fuente", fuente.trim()));
        return historial(fecha, fecha, tipo).stream().filter(r -> r.id().equals(id)).findFirst().orElseThrow();
    }

    private static String vacio(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    /* ----------------------------- BCB ----------------------------- */

    /** Extrae fecha y valor del bloque "Tipo de cambio oficial" del portal del BCB. */
    public static LecturaBcb interpretar(String html) {
        // Se busca el atributo class del elemento (la hoja de estilos tambien nombra "is-tc-oficial").
        Matcher m = BLOQUE.matcher(html);
        int i = m.find() ? m.start() : -1;
        if (i < 0) {
            throw new IllegalStateException("No se encontro el bloque del tipo de cambio oficial en el portal del BCB");
        }
        String bloque = html.substring(i, Math.min(html.length(), i + 4000));
        Matcher f = FECHA.matcher(bloque);
        Matcher v = VALOR.matcher(bloque);
        if (!f.find() || !v.find()) {
            throw new IllegalStateException("El portal del BCB cambio de formato: no se pudo leer la fecha o el valor");
        }
        // El patron admite un solo separador, que siempre es el decimal ("12,07" o "6.96").
        BigDecimal valor = new BigDecimal(v.group(1).replace(',', '.'));
        if (valor.compareTo(new BigDecimal("3")) < 0 || valor.compareTo(new BigDecimal("100")) > 0) {
            throw new IllegalStateException("Valor fuera de rango leido del BCB: " + valor);
        }
        return new LecturaBcb(LocalDate.parse(f.group(1)), valor);
    }

    public LecturaBcb leerBcb() {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(URL_BCB))
                .timeout(Duration.ofSeconds(20))
                .header("User-Agent", "Mozilla/5.0 (compatible; SistemaGestionComercial/1.0)")
                .header("Accept", "text/html")
                .GET().build();
            HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() != 200) {
                throw new IllegalStateException("El portal del BCB respondio con el codigo " + resp.statusCode());
            }
            return interpretar(resp.body());
        } catch (IOException e) {
            throw new IllegalStateException("No se pudo conectar con el portal del BCB: " + e.getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Consulta al BCB interrumpida", e);
        }
    }

    /**
     * Lee el TCO del BCB y lo registra como OFICIAL. No sobrescribe un valor
     * registrado manualmente para la misma fecha. Sin transaccion: la consulta
     * HTTP no debe retener una conexion de la base de datos.
     */
    public ResultadoBcb actualizarDesdeBcb(Integer idUsuario) {
        LecturaBcb l;
        try {
            l = leerBcb();
        } catch (IllegalStateException e) {
            LOG.warn("Tipo de cambio BCB: {}", e.getMessage());
            return new ResultadoBcb("ERROR", e.getMessage() + ". Registre el valor manualmente.", null);
        }
        List<Registro> actual = historial(l.fecha(), l.fecha(), "OFICIAL");
        if (!actual.isEmpty()) {
            Registro r = actual.get(0);
            if (!r.fuente().startsWith("BCB")) {
                return new ResultadoBcb("SIN_CAMBIOS", "Ya existe un tipo de cambio oficial registrado manualmente para "
                    + l.fecha() + " (Bs " + r.valorVenta() + "); no se sobrescribe.", r);
            }
            if (r.valorVenta().compareTo(l.valor()) == 0) {
                return new ResultadoBcb("SIN_CAMBIOS", "El tipo de cambio del " + l.fecha() + " ya estaba actualizado.", r);
            }
        }
        Registro r = registrar(l.fecha(), "OFICIAL", l.valor(), l.valor(), "BCB (automático)",
            "Tipo de Cambio Oficial leído del portal del BCB", idUsuario);
        return new ResultadoBcb("ACTUALIZADO", "Tipo de cambio oficial del " + l.fecha() + ": Bs " + l.valor(), r);
    }

    /** Tarea diaria: el TCO se publica en la manana; se reintenta al mediodia y en la tarde. */
    @Scheduled(cron = "0 30 8,12,16 * * *", zone = "America/La_Paz")
    public void tareaBcb() {
        Integer admin = jdbc.query("""
            SELECT u.id_usuario FROM triguero.usuario u JOIN triguero.rol r ON r.id_rol = u.id_rol
             WHERE r.nombre = 'ADMINISTRADOR' AND u.activo ORDER BY u.id_usuario LIMIT 1
            """, rs -> rs.next() ? rs.getInt(1) : null);
        if (admin == null) {
            return;
        }
        ResultadoBcb r = actualizarDesdeBcb(admin);
        LOG.info("Tipo de cambio BCB: {} - {}", r.estado(), r.mensaje());
    }
}
