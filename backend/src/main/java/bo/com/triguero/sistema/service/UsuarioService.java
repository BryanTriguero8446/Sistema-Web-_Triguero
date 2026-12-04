package bo.com.triguero.sistema.service;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.Roles;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/** Gestion de usuarios y roles (solo ADMINISTRADOR). Los usuarios no se eliminan: se desactivan. */
@Service
public class UsuarioService {

    private static final Set<String> ROLES = Set.of(Roles.ADMIN, Roles.ASESOR, Roles.VENDEDOR, Roles.ALMACEN);

    private final JdbcTemplate jdbc;
    private final PasswordEncoder encoder;
    private final BitacoraService bitacora;

    public UsuarioService(JdbcTemplate jdbc, PasswordEncoder encoder, BitacoraService bitacora) {
        this.jdbc = jdbc;
        this.encoder = encoder;
        this.bitacora = bitacora;
    }

    public record UsuarioFila(Integer id, String username, String nombre, String rol, String telefono, boolean activo,
                              LocalDateTime ultimoAcceso, LocalDateTime fechaCreacion) {
    }

    @Transactional(readOnly = true)
    public List<UsuarioFila> listar() {
        return jdbc.query("""
            SELECT u.id_usuario, u.username, u.nombre_completo, r.nombre, u.telefono, u.activo, u.ultimo_acceso,
                   u.fecha_creacion
              FROM triguero.usuario u JOIN triguero.rol r ON r.id_rol = u.id_rol
             ORDER BY u.activo DESC, r.id_rol, u.nombre_completo
            """, (rs, i) -> new UsuarioFila(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getString(5), rs.getBoolean(6), rs.getObject(7, LocalDateTime.class), rs.getObject(8, LocalDateTime.class)));
    }

    private static void validarRol(String rol) {
        if (!ROLES.contains(rol)) {
            throw NegocioException.invalido("Rol no valido: " + rol);
        }
    }

    private static void validarClave(String clave) {
        if (clave == null || clave.length() < 8 || !clave.matches(".*\\d.*") || !clave.matches(".*[A-Za-z].*")) {
            throw NegocioException.invalido("La contrasena debe tener al menos 8 caracteres, con letras y numeros");
        }
    }

    private int adminsActivos(Integer excepto) {
        Integer n = jdbc.queryForObject("""
            SELECT COUNT(*) FROM triguero.usuario u JOIN triguero.rol r ON r.id_rol = u.id_rol
             WHERE r.nombre = 'ADMINISTRADOR' AND u.activo AND u.id_usuario <> ?
            """, Integer.class, excepto == null ? -1 : excepto);
        return n == null ? 0 : n;
    }

    @Transactional
    public UsuarioFila crear(String nombre, String username, String rol, String telefono, String clave,
                             UsuarioAutenticado autor) {
        validarRol(rol);
        validarClave(clave);
        String user = username.trim().toLowerCase();
        if (!user.matches("[a-z0-9._]{3,40}")) {
            throw NegocioException.invalido("El usuario solo admite letras minusculas, numeros, punto y guion bajo (3 a 40)");
        }
        Integer existe = jdbc.queryForObject("SELECT COUNT(*) FROM triguero.usuario WHERE lower(username) = ?",
            Integer.class, user);
        if (existe != null && existe > 0) {
            throw NegocioException.conflicto("El usuario " + user + " ya existe");
        }
        Integer id = jdbc.queryForObject("""
            INSERT INTO triguero.usuario (id_rol, nombre_completo, username, password_hash, telefono)
            SELECT id_rol, ?, ?, ?, ? FROM triguero.rol WHERE nombre = ? RETURNING id_usuario
            """, Integer.class, nombre.trim(), user, encoder.encode(clave),
            telefono == null || telefono.isBlank() ? null : telefono.trim(), rol);
        bitacora.registrar(autor.id(), "CREAR", "usuario", id.longValue(), Map.of("username", user, "rol", rol));
        return listar().stream().filter(u -> u.id().equals(id)).findFirst().orElseThrow();
    }

    @Transactional
    public UsuarioFila actualizar(Integer id, String nombre, String rol, String telefono, Boolean activo,
                                  UsuarioAutenticado autor) {
        UsuarioFila actual = listar().stream().filter(u -> u.id().equals(id)).findFirst()
            .orElseThrow(() -> NegocioException.noEncontrado("Usuario"));
        String nuevoRol = rol == null ? actual.rol() : rol;
        boolean nuevoActivo = activo == null ? actual.activo() : activo;
        validarRol(nuevoRol);
        if (id.equals(autor.id()) && (!nuevoActivo || !nuevoRol.equals(actual.rol()))) {
            throw NegocioException.conflicto("No puede desactivarse ni cambiar su propio rol");
        }
        boolean dejaDeSerAdmin = Roles.ADMIN.equals(actual.rol()) && actual.activo()
            && (!Roles.ADMIN.equals(nuevoRol) || !nuevoActivo);
        if (dejaDeSerAdmin && adminsActivos(id) == 0) {
            throw NegocioException.conflicto("Debe quedar al menos un administrador activo");
        }
        jdbc.update("""
            UPDATE triguero.usuario
               SET nombre_completo = ?, telefono = ?, activo = ?,
                   id_rol = (SELECT id_rol FROM triguero.rol WHERE nombre = ?)
             WHERE id_usuario = ?
            """, nombre == null || nombre.isBlank() ? actual.nombre() : nombre.trim(),
            telefono == null ? actual.telefono() : (telefono.isBlank() ? null : telefono.trim()), nuevoActivo, nuevoRol, id);
        bitacora.registrar(autor.id(), "MODIFICAR", "usuario", id.longValue(), Map.of(
            "rolAnterior", actual.rol(), "rolNuevo", nuevoRol, "activo", nuevoActivo));
        return listar().stream().filter(u -> u.id().equals(id)).findFirst().orElseThrow();
    }

    @Transactional
    public void restablecerClave(Integer id, String clave, UsuarioAutenticado autor) {
        validarClave(clave);
        int n = jdbc.update("UPDATE triguero.usuario SET password_hash = ? WHERE id_usuario = ?", encoder.encode(clave), id);
        if (n == 0) {
            throw NegocioException.noEncontrado("Usuario");
        }
        bitacora.registrar(autor.id(), "MODIFICAR", "usuario", id.longValue(), Map.of("accion", "RESTABLECER_CLAVE"));
    }
}
