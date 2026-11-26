package bo.com.triguero.sistema.config;

import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app")
public record AppProperties(Jwt jwt, Cors cors, Prediccion prediccion) {

    public record Jwt(String secret, long expiracionMinutos) {
    }

    public record Cors(List<String> origenesPermitidos) {
    }

    public record Prediccion(String url) {
    }
}
