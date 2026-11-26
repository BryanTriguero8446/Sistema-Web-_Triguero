package bo.com.triguero.sistema.security;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Date;
import java.util.Optional;

import javax.crypto.SecretKey;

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

    public JwtService(AppProperties props) {
        byte[] bytes = props.jwt().secret().getBytes(StandardCharsets.UTF_8);
        if (bytes.length < 32) {
            throw new IllegalStateException("JWT_SECRET debe tener al menos 32 caracteres");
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
