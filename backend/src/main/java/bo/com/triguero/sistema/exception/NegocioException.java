package bo.com.triguero.sistema.exception;

import org.springframework.http.HttpStatus;

/** Error de negocio con su codigo HTTP (400, 401, 404, 409). */
public class NegocioException extends RuntimeException {

    private final HttpStatus estado;

    public NegocioException(HttpStatus estado, String mensaje) {
        super(mensaje);
        this.estado = estado;
    }

    public HttpStatus getEstado() {
        return estado;
    }

    public static NegocioException noEncontrado(String que) {
        return new NegocioException(HttpStatus.NOT_FOUND, que + " no encontrado");
    }

    public static NegocioException invalido(String mensaje) {
        return new NegocioException(HttpStatus.BAD_REQUEST, mensaje);
    }

    public static NegocioException conflicto(String mensaje) {
        return new NegocioException(HttpStatus.CONFLICT, mensaje);
    }

    /** Accion no permitida para el rol del usuario (403). */
    public static NegocioException prohibido(String mensaje) {
        return new NegocioException(HttpStatus.FORBIDDEN, mensaje);
    }

    public static NegocioException noAutorizado() {
        return new NegocioException(HttpStatus.UNAUTHORIZED, "Sesion no valida");
    }
}
