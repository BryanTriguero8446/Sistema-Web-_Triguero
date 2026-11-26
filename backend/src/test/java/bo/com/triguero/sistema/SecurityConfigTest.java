package bo.com.triguero.sistema;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

class SecurityConfigTest {

    @Test
    void bcryptAceptaHashGeneradoPorPgcrypto() {
        BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
        String hash = encoder.encode("clave-prueba");
        assertThat(hash).startsWith("$2");
        assertThat(encoder.matches("clave-prueba", hash)).isTrue();
        assertThat(encoder.matches("otra", hash)).isFalse();
    }
}
