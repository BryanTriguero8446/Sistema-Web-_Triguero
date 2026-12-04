package bo.com.triguero.sistema.security;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Component;

/**
 * Proteccion contra fuerza bruta en el inicio de sesion (OWASP ASVS 2.2.1).
 * Cuenta los intentos fallidos por nombre de usuario dentro de una ventana de
 * 15 minutos; al llegar a 5, la cuenta queda bloqueada hasta que pase la ventana.
 * Un inicio de sesion correcto limpia el contador.
 *
 * No se limita por direccion IP: detras del proxy de Vite o de un proxy inverso
 * todas las solicitudes llegan con la misma IP y se bloquearia a todos los usuarios.
 * El contador vive en memoria y se reinicia con el servidor.
 */
@Component
public class LimiteIntentos {

    public static final int MAX_FALLOS = 5;
    public static final Duration VENTANA = Duration.ofMinutes(15);

    private record Contador(int fallos, Instant desde) {
    }

    private final Map<String, Contador> contadores = new ConcurrentHashMap<>();

    private static String clave(String username) {
        return username == null ? "" : username.trim().toLowerCase();
    }

    /** true si el usuario llego al limite de intentos fallidos dentro de la ventana. */
    public boolean bloqueado(String username) {
        String k = clave(username);
        Contador c = contadores.get(k);
        if (c == null) {
            return false;
        }
        if (Instant.now().isAfter(c.desde().plus(VENTANA))) {
            contadores.remove(k);
            return false;
        }
        return c.fallos() >= MAX_FALLOS;
    }

    public void registrarFallo(String username) {
        Instant ahora = Instant.now();
        contadores.merge(clave(username), new Contador(1, ahora), (a, b) ->
            ahora.isAfter(a.desde().plus(VENTANA)) ? new Contador(1, ahora) : new Contador(a.fallos() + 1, a.desde()));
        if (contadores.size() > 10_000) {   // evita que el mapa crezca sin limite
            contadores.entrySet().removeIf(e -> ahora.isAfter(e.getValue().desde().plus(VENTANA)));
        }
    }

    public void registrarExito(String username) {
        contadores.remove(clave(username));
    }
}
