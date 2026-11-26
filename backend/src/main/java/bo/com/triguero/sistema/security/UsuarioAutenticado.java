package bo.com.triguero.sistema.security;

/** Datos del usuario autenticado que viajan en el token JWT. */
public record UsuarioAutenticado(Integer id, String username, String nombre, String rol) {
}
