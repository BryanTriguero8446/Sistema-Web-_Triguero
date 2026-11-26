package bo.com.triguero.sistema.dto;

import java.time.Instant;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public final class AuthDtos {

    private AuthDtos() {
    }

    public record LoginSolicitud(
        @NotBlank @Size(max = 40) String username,
        @NotBlank @Size(max = 100) String password) {
    }

    public record UsuarioSesion(Integer id, String username, String nombre, String rol) {
    }

    public record LoginRespuesta(String token, Instant expira, UsuarioSesion usuario) {
    }
}
