package bo.com.triguero.sistema.security;

import java.io.IOException;
import java.util.List;

import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/** Lee el encabezado "Authorization: Bearer ..." y autentica la solicitud. */
@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    private final JwtService jwt;
    private final JdbcTemplate jdbc;

    public JwtAuthFilter(JwtService jwt, JdbcTemplate jdbc) {
        this.jwt = jwt;
        this.jdbc = jdbc;
    }

    /** Rol vigente del usuario si sigue activo; null si fue desactivado o no existe. */
    private String rolVigente(Integer idUsuario) {
        if (idUsuario == null) {
            return null;
        }
        List<String> r = jdbc.queryForList("""
            SELECT r.nombre FROM triguero.usuario u JOIN triguero.rol r ON r.id_rol = u.id_rol
             WHERE u.id_usuario = ? AND u.activo
            """, String.class, idUsuario);
        return r.isEmpty() ? null : r.get(0);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
        throws ServletException, IOException {
        String h = req.getHeader(HttpHeaders.AUTHORIZATION);
        if (h != null && h.startsWith("Bearer ")) {
            jwt.validar(h.substring(7)).ifPresent(t -> {
                // La firma no basta: el usuario debe seguir activo y se usa su rol actual.
                String rol = rolVigente(t.id());
                if (rol == null) {
                    return;   // desactivado: la solicitud queda sin autenticar (401)
                }
                var u = new UsuarioAutenticado(t.id(), t.username(), t.nombre(), rol);
                var auth = new UsernamePasswordAuthenticationToken(
                    u, null, List.of(new SimpleGrantedAuthority("ROLE_" + rol)));
                SecurityContextHolder.getContext().setAuthentication(auth);
            });
        }
        chain.doFilter(req, res);
    }
}
