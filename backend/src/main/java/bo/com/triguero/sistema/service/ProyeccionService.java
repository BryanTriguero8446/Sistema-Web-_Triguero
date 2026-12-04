package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import bo.com.triguero.sistema.config.AppProperties;
import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/**
 * Proyeccion de la demanda semanal. Lee las ventas por semana (v_ventas_semanales,
 * solo semanas completas), las envia al servicio de prediccion, que compara los
 * algoritmos y elige el de menor error, y guarda el modelo como unico activo
 * (RN-17) con sus proyecciones e intervalos (RN-18).
 */
@Service
public class ProyeccionService {

    private static final DateTimeFormatter VERSION = DateTimeFormatter.ofPattern("'v'yyyyMMdd-HHmmss");
    private static final DateTimeFormatter DIA = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;
    private final ObjectMapper json;
    private final RestClient cliente;

    public ProyeccionService(JdbcTemplate jdbc, BitacoraService bitacora, ObjectMapper json, AppProperties props,
                             RestClient.Builder builder) {
        this.jdbc = jdbc;
        this.bitacora = bitacora;
        this.json = json;
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(3));
        f.setReadTimeout(Duration.ofMinutes(3));
        String url = props.prediccion() == null || props.prediccion().url() == null
            ? "http://localhost:8000" : props.prediccion().url();
        // El builder de Spring Boot usa el mismo ObjectMapper (fechas ISO, no arreglos).
        this.cliente = builder.baseUrl(url).requestFactory(f).build();
    }

    /* ----------------------- contrato con el servicio Python ----------------------- */

    record PuntoSerie(@JsonProperty("semana_inicio") LocalDate semanaInicio,
                      @JsonProperty("cantidad_vendida") BigDecimal cantidadVendida) {
    }

    record SerieProducto(@JsonProperty("id_producto") Integer idProducto, List<PuntoSerie> serie) {
    }

    record SolicitudEntrenamiento(int horizonte, @JsonProperty("semanas_prueba") int semanasPrueba,
                                  List<SerieProducto> series) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record PuntoProyectado(@JsonProperty("periodo_inicio") LocalDate periodoInicio,
                           @JsonProperty("periodo_fin") LocalDate periodoFin,
                           @JsonProperty("cantidad_proyectada") BigDecimal cantidad,
                           @JsonProperty("limite_inferior") BigDecimal inferior,
                           @JsonProperty("limite_superior") BigDecimal superior) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record ResultadoProducto(@JsonProperty("id_producto") Integer idProducto, List<PuntoProyectado> proyecciones) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record MetricaModelo(String algoritmo, BigDecimal mae, BigDecimal rmse, BigDecimal r2, BigDecimal mase) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record RespuestaEntrenamiento(String algoritmo, String granularidad,
                                  @JsonProperty("semanas_prueba") int semanasPrueba,
                                  @JsonProperty("productos_evaluados") int productosEvaluados,
                                  List<Integer> omitidos, List<MetricaModelo> metricas, JsonNode parametros,
                                  List<ResultadoProducto> resultados) {
    }

    /* ----------------------------------- DTOs ----------------------------------- */

    public record ModeloActivo(Integer id, String algoritmo, String version, LocalDateTime fechaEntrenamiento,
                               String periodoDatos, BigDecimal mae, BigDecimal rmse, BigDecimal r2, BigDecimal mase,
                               int semanasPrueba, List<MetricaModelo> comparacion, List<String> omitidos) {
    }

    public record ProductoProyectado(Integer idProducto, String codigo, String producto, String unidad,
                                     BigDecimal stock, int semanasHistorial, BigDecimal promedio4,
                                     BigDecimal proximaSemana, BigDecimal inferior, BigDecimal superior,
                                     BigDecimal horizonteTotal) {
    }

    public record EstadoProyecciones(boolean servicioDisponible, int minSemanas, ModeloActivo modelo,
                                     List<ProductoProyectado> productos) {
    }

    public record PuntoHistorial(LocalDate semana, BigDecimal cantidad) {
    }

    public record PuntoFuturo(LocalDate inicio, LocalDate fin, BigDecimal cantidad, BigDecimal inferior,
                              BigDecimal superior) {
    }

    public record SerieDetalle(Integer idProducto, String producto, String unidad, List<PuntoHistorial> historial,
                               List<PuntoFuturo> proyeccion) {
    }

    /* --------------------------------- consulta --------------------------------- */

    private int minSemanas() {
        try {
            JsonNode s = cliente.get().uri("/salud").retrieve().body(JsonNode.class);
            return s != null && s.has("min_semanas") ? s.get("min_semanas").asInt(26) : 26;
        } catch (RuntimeException e) {
            return -1;
        }
    }

    @Transactional(readOnly = true)
    public EstadoProyecciones estado() {
        int min = minSemanas();
        ModeloActivo modelo = modeloActivo();
        LocalDate semana = semanaActual();
        List<ProductoProyectado> productos = jdbc.query("""
            SELECT p.id_producto, p.codigo, p.nombre, um.abreviatura, p.stock_actual,
                   (SELECT COUNT(*) FROM triguero.v_ventas_semanales v
                     WHERE v.id_producto = p.id_producto AND v.semana_inicio < ?)::int,
                   (SELECT COALESCE(AVG(v.cantidad_vendida), 0) FROM triguero.v_ventas_semanales v
                     WHERE v.id_producto = p.id_producto AND v.semana_inicio < ? AND v.semana_inicio >= ?::date - 28),
                   pv.cantidad_proyectada, pv.limite_inferior, pv.limite_superior,
                   (SELECT SUM(x.cantidad_proyectada) FROM triguero.proyeccion_venta x
                     WHERE x.id_modelo = ? AND x.id_producto = p.id_producto)
              FROM triguero.producto p
              JOIN triguero.unidad_medida um ON um.id_unidad = p.id_unidad
              LEFT JOIN triguero.proyeccion_venta pv ON pv.id_producto = p.id_producto AND pv.id_modelo = ?
                                                   AND pv.periodo_inicio = ?
             WHERE p.activo
             ORDER BY pv.cantidad_proyectada DESC NULLS LAST, p.nombre
            """, (rs, i) -> new ProductoProyectado(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getBigDecimal(5), rs.getInt(6), rs.getBigDecimal(7).setScale(2, java.math.RoundingMode.HALF_UP),
            rs.getBigDecimal(8), rs.getBigDecimal(9), rs.getBigDecimal(10), rs.getBigDecimal(11)),
            semana, semana, semana, modelo == null ? -1 : modelo.id(), modelo == null ? -1 : modelo.id(),
            semana.plusWeeks(1));
        return new EstadoProyecciones(min > 0, Math.abs(min), modelo, productos);
    }

    private ModeloActivo modeloActivo() {
        List<ModeloActivo> r = jdbc.query("""
            SELECT id_modelo, algoritmo, version, fecha_entrenamiento, periodo_datos, mae, rmse, r2, parametros::text
              FROM triguero.modelo_prediccion WHERE activo
            """, (rs, i) -> {
            JsonNode p = leer(rs.getString(9));
            List<MetricaModelo> comp = new ArrayList<>();
            if (p.has("comparacion")) {
                p.get("comparacion").forEach(m -> comp.add(json.convertValue(m, MetricaModelo.class)));
            }
            List<String> omitidos = new ArrayList<>();
            if (p.has("omitidos")) {
                p.get("omitidos").forEach(o -> omitidos.add(o.asText()));
            }
            return new ModeloActivo(rs.getInt(1), rs.getString(2), rs.getString(3),
                rs.getObject(4, LocalDateTime.class), rs.getString(5), rs.getBigDecimal(6), rs.getBigDecimal(7),
                rs.getBigDecimal(8), p.has("mase") ? p.get("mase").decimalValue() : null,
                p.path("semanasPrueba").asInt(0), comp, omitidos);
        });
        return r.isEmpty() ? null : r.get(0);
    }

    private JsonNode leer(String texto) {
        try {
            return texto == null ? json.createObjectNode() : json.readTree(texto);
        } catch (Exception e) {
            return json.createObjectNode();
        }
    }

    @Transactional(readOnly = true)
    public SerieDetalle serie(Integer idProducto) {
        List<Object[]> p = jdbc.query("""
            SELECT p.nombre, um.abreviatura FROM triguero.producto p
              JOIN triguero.unidad_medida um ON um.id_unidad = p.id_unidad WHERE p.id_producto = ?
            """, (rs, i) -> new Object[] {rs.getString(1), rs.getString(2)}, idProducto);
        if (p.isEmpty()) {
            throw NegocioException.noEncontrado("Producto");
        }
        List<PuntoHistorial> hist = jdbc.query("""
            SELECT semana_inicio, cantidad_vendida FROM (
                SELECT semana_inicio, cantidad_vendida FROM triguero.v_ventas_semanales
                 WHERE id_producto = ? AND semana_inicio < ? ORDER BY semana_inicio DESC LIMIT 52) x
             ORDER BY semana_inicio
            """, (rs, i) -> new PuntoHistorial(rs.getObject(1, LocalDate.class), rs.getBigDecimal(2)),
            idProducto, semanaActual());
        List<PuntoFuturo> fut = jdbc.query("""
            SELECT pv.periodo_inicio, pv.periodo_fin, pv.cantidad_proyectada, pv.limite_inferior, pv.limite_superior
              FROM triguero.proyeccion_venta pv
              JOIN triguero.modelo_prediccion m ON m.id_modelo = pv.id_modelo AND m.activo
             WHERE pv.id_producto = ? ORDER BY pv.periodo_inicio
            """, (rs, i) -> new PuntoFuturo(rs.getObject(1, LocalDate.class), rs.getObject(2, LocalDate.class),
            rs.getBigDecimal(3), rs.getBigDecimal(4), rs.getBigDecimal(5)), idProducto);
        return new SerieDetalle(idProducto, (String) p.get(0)[0], (String) p.get(0)[1], hist, fut);
    }

    /* --------------------------------- generacion --------------------------------- */

    /** Lunes de la semana en curso: solo se usan semanas completas. */
    private static LocalDate semanaActual() {
        LocalDate hoy = CotizacionService.hoy();
        return hoy.minusDays(hoy.getDayOfWeek().getValue() - 1L);
    }

    @Transactional
    public EstadoProyecciones generar(int horizonte, int semanasPrueba, UsuarioAutenticado autor) {
        LocalDate semana = semanaActual();
        Map<Integer, List<PuntoSerie>> porProducto = new LinkedHashMap<>();
        jdbc.query("""
            SELECT v.id_producto, v.semana_inicio, v.cantidad_vendida
              FROM triguero.v_ventas_semanales v JOIN triguero.producto p ON p.id_producto = v.id_producto
             WHERE p.activo AND v.semana_inicio < ?
             ORDER BY v.id_producto, v.semana_inicio
            """, rs -> {
            porProducto.computeIfAbsent(rs.getInt(1), k -> new ArrayList<>())
                .add(new PuntoSerie(rs.getObject(2, LocalDate.class), rs.getBigDecimal(3)));
        }, semana);
        if (porProducto.isEmpty()) {
            throw NegocioException.conflicto("No hay ventas registradas para proyectar");
        }
        List<SerieProducto> series = porProducto.entrySet().stream()
            .map(e -> new SerieProducto(e.getKey(), e.getValue())).toList();

        RespuestaEntrenamiento r;
        try {
            r = cliente.post().uri("/modelos/entrenar").contentType(MediaType.APPLICATION_JSON)
                .body(new SolicitudEntrenamiento(horizonte, semanasPrueba, series))
                .retrieve().body(RespuestaEntrenamiento.class);
        } catch (RestClientResponseException e) {
            JsonNode d = leer(e.getResponseBodyAsString());
            JsonNode detalle = d.path("detail");
            String det = detalle.isTextual() ? detalle.asText()
                : detalle.isArray() && detalle.size() > 0 ? detalle.get(0).path("msg").asText()
                : "error " + e.getStatusCode().value();
            throw NegocioException.conflicto("El servicio de prediccion rechazo la solicitud: " + det);
        } catch (ResourceAccessException e) {
            throw NegocioException.conflicto("El servicio de prediccion no esta disponible. Inicielo con: "
                + "uvicorn app.main:app --port 8000 (carpeta prediccion)");
        }
        if (r == null || r.resultados() == null) {
            throw NegocioException.conflicto("El servicio de prediccion no devolvio resultados");
        }

        LocalDateTime ahora = CotizacionService.ahora();
        LocalDate primera = series.stream().flatMap(s -> s.serie().stream()).map(PuntoSerie::semanaInicio)
            .min(LocalDate::compareTo).orElse(semana);
        long semanas = java.time.temporal.ChronoUnit.WEEKS.between(primera, semana);
        String periodo = primera.format(DIA) + " - " + semana.minusDays(1).format(DIA) + " (" + semanas + " sem.)";
        MetricaModelo elegido = r.metricas().stream().filter(m -> m.algoritmo().equals(r.algoritmo())).findFirst()
            .orElseThrow(() -> NegocioException.conflicto("Respuesta del servicio incompleta"));

        Map<String, Object> parametros = new LinkedHashMap<>();
        parametros.put("parametros", r.parametros());
        parametros.put("mase", elegido.mase());
        parametros.put("semanasPrueba", r.semanasPrueba());
        parametros.put("horizonte", horizonte);
        parametros.put("productosEvaluados", r.productosEvaluados());
        List<String> omitidos = new ArrayList<>();
        for (Integer id : r.omitidos()) {
            omitidos.addAll(jdbc.queryForList("SELECT codigo FROM triguero.producto WHERE id_producto = ?",
                String.class, id));
        }
        parametros.put("omitidos", omitidos);
        parametros.put("comparacion", r.metricas());
        String parametrosJson;
        try {
            parametrosJson = json.writeValueAsString(parametros);
        } catch (Exception e) {
            parametrosJson = "{}";
        }

        jdbc.update("UPDATE triguero.modelo_prediccion SET activo = FALSE WHERE activo");
        BigDecimal r2 = elegido.r2() == null ? null : elegido.r2().max(new BigDecimal("-9.9999"));
        Integer idModelo = jdbc.queryForObject("""
            INSERT INTO triguero.modelo_prediccion (algoritmo, version, fecha_entrenamiento, periodo_datos, mae, rmse,
                                                    r2, parametros, activo)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, TRUE) RETURNING id_modelo
            """, Integer.class, r.algoritmo(), ahora.format(VERSION), ahora,
            periodo.length() > 50 ? periodo.substring(0, 50) : periodo, elegido.mae(), elegido.rmse(), r2,
            parametrosJson);
        int filas = 0;
        for (ResultadoProducto rp : r.resultados()) {
            for (PuntoProyectado p : rp.proyecciones()) {
                jdbc.update("""
                    INSERT INTO triguero.proyeccion_venta (id_modelo, id_producto, periodo_inicio, periodo_fin,
                                                           granularidad, cantidad_proyectada, limite_inferior,
                                                           limite_superior, fecha_generacion)
                    VALUES (?, ?, ?, ?, 'SEMANAL', ?, ?, ?, ?)
                    """, idModelo, rp.idProducto(), p.periodoInicio(), p.periodoFin(), p.cantidad(), p.inferior(),
                    p.superior(), ahora);
                filas++;
            }
        }
        Map<String, Object> det = new LinkedHashMap<>();
        det.put("algoritmo", r.algoritmo());
        det.put("mae", elegido.mae());
        det.put("rmse", elegido.rmse());
        det.put("mase", elegido.mase());
        det.put("productos", r.productosEvaluados());
        det.put("proyecciones", filas);
        bitacora.registrar(autor.id(), "CREAR", "modelo_prediccion", idModelo.longValue(), det);
        return estado();
    }
}
