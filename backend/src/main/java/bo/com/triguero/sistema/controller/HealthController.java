package bo.com.triguero.sistema.controller;

import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/health")
public class HealthController {

    private final JdbcTemplate jdbc;

    public HealthController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping
    public Map<String, Object> estado() {
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("servicio", "sistema-triguero-backend");
        r.put("fecha", OffsetDateTime.now().toString());
        try {
            Integer tablas = jdbc.queryForObject(
                "SELECT COUNT(*) FROM information_schema.tables "
                    + "WHERE table_schema = 'triguero' AND table_type = 'BASE TABLE'",
                Integer.class);
            r.put("baseDatos", "OK");
            r.put("tablas", tablas);
        } catch (Exception e) {
            r.put("baseDatos", "ERROR");
        }
        return r;
    }
}
