package bo.com.triguero.sistema.service;

import java.time.LocalDateTime;
import java.time.ZoneId;

import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.dto.AuthDtos.LoginRespuesta;
import bo.com.triguero.sistema.dto.AuthDtos.LoginSolicitud;
import bo.com.triguero.sistema.dto.AuthDtos.UsuarioSesion;
import bo.com.triguero.sistema.entity.Usuario;
import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.repository.UsuarioRepository;
import bo.com.triguero.sistema.security.JwtService;
import bo.com.triguero.sistema.security.LimiteIntentos;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

@Service
public class AuthService {

    // Mensaje generico: no revela si el usuario existe (Tabla 46).
    private static final String CREDENCIALES = "Usuario o contrasena incorrectos";

    private final UsuarioRepository usuarios;
    private final PasswordEncoder encoder;
    private final JwtService jwt;
    private final BitacoraService bitacora;
    private final LimiteIntentos limite;

    public AuthService(UsuarioRepository usuarios, PasswordEncoder encoder, JwtService jwt, BitacoraService bitacora,
                       LimiteIntentos limite) {
        this.usuarios = usuarios;
        this.encoder = encoder;
        this.jwt = jwt;
        this.bitacora = bitacora;
        this.limite = limite;
    }

    @Transactional
    public LoginRespuesta login(LoginSolicitud s) {
        if (limite.bloqueado(s.username())) {
            throw new NegocioException(HttpStatus.TOO_MANY_REQUESTS,
                "Demasiados intentos fallidos. Espere 15 minutos e intente de nuevo");
        }
        Usuario u = usuarios.findByUsernameIgnoreCase(s.username().trim())
            .filter(Usuario::isActivo)
            .filter(x -> encoder.matches(s.password(), x.getPasswordHash()))
            .orElse(null);
        if (u == null) {
            limite.registrarFallo(s.username());
            throw new NegocioException(HttpStatus.UNAUTHORIZED, CREDENCIALES);
        }
        limite.registrarExito(s.username());

        u.setUltimoAcceso(LocalDateTime.now(ZoneId.of("America/La_Paz")));
        bitacora.registrar(u.getId(), "LOGIN", "usuario", u.getId().longValue(), null);

        var autenticado = new UsuarioAutenticado(u.getId(), u.getUsername(), u.getNombreCompleto(), u.getRol().getNombre());
        var t = jwt.emitir(autenticado);
        return new LoginRespuesta(t.token(), t.expira(),
            new UsuarioSesion(u.getId(), u.getUsername(), u.getNombreCompleto(), u.getRol().getNombre()));
    }
}
