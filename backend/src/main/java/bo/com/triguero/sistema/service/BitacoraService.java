package bo.com.triguero.sistema.service;

import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;

/** Registro de operaciones sensibles en la tabla bitacora (RN-15). */
@Service
public class BitacoraService {

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public BitacoraService(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public void registrar(Integer idUsuario, String accion, String entidad, Long idRegistro, Map<String, ?> detalle) {
        String d;
        try {
            d = detalle == null ? null : json.writeValueAsString(detalle);
        } catch (JsonProcessingException e) {
            d = null;
        }
        jdbc.update("""
            INSERT INTO triguero.bitacora (id_usuario, accion, entidad, id_registro, detalle)
            VALUES (?, ?, ?, ?, ?::jsonb)
            """, idUsuario, accion, entidad, idRegistro, d);
    }
}
