package bo.com.triguero.sistema.security;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Date;
import java.util.Optional;

import javax.crypto.SecretKey;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import bo.com.triguero.sistema.config.AppProperties;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;

/** Emision y validacion de tokens JWT firmados con HMAC-SHA256 (RFC 7519). */
@Service
public class JwtService {

    private static final String EMISOR = "sistema-triguero";

    private final SecretKey clave;
    private final long minutos;

    /** Valor de ejemplo que estuvo en application.yml: nunca se acepta como clave. */
    private static final String CLAVE_DE_EJEMPLO = "cambiar-esta-clave-en-produccion-minimo-32-caracteres";
    private static final Logger LOG = LoggerFactory.getLogger(JwtService.class);

    public JwtService(AppProperties props) {
        String secreto = props.jwt().secret();
        byte[] bytes;
        if (secreto == null || secreto.isBlank() || CLAVE_DE_EJEMPLO.equals(secreto)) {
            // Sin clave configurada se usa una aleatoria: nadie puede firmar tokens con una
            // clave conocida. Las sesiones se invalidan al reiniciar el servidor.
            bytes = new byte[64];
            new SecureRandom().nextBytes(bytes);
            LOG.warn("JWT_SECRET no configurado: se genero una clave aleatoria para esta ejecucion");
        } else {
            bytes = secreto.getBytes(StandardCharsets.UTF_8);
            if (bytes.length < 32) {
                throw new IllegalStateException("JWT_SECRET debe tener al menos 32 caracteres");
            }
        }
        this.clave = Keys.hmacShaKeyFor(bytes);
        this.minutos = props.jwt().expiracionMinutos();
    }

    public record TokenEmitido(String token, Instant expira) {
    }

    public TokenEmitido emitir(UsuarioAutenticado u) {
        Instant ahora = Instant.now();
        Instant expira = ahora.plus(minutos, ChronoUnit.MINUTES);
        String token = Jwts.builder()
            .issuer(EMISOR)
            .subject(u.username())
            .claim("id", u.id())
            .claim("nombre", u.nombre())
            .claim("rol", u.rol())
            .issuedAt(Date.from(ahora))
            .expiration(Date.from(expira))
            .signWith(clave)
            .compact();
        return new TokenEmitido(token, expira);
    }

    public Optional<UsuarioAutenticado> validar(String token) {
        try {
            Claims c = Jwts.parser()
                .verifyWith(clave)
                .requireIssuer(EMISOR)
                .build()
                .parseSignedClaims(token)
                .getPayload();
            return Optional.of(new UsuarioAutenticado(
                c.get("id", Integer.class), c.getSubject(), c.get("nombre", String.class), c.get("rol", String.class)));
        } catch (JwtException | IllegalArgumentException e) {
            return Optional.empty();
        }
    }
}
