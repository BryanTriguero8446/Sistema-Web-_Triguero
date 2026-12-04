package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.dto.ViguetaDtos.TramoResultado;
import bo.com.triguero.sistema.dto.ViguetaDtos.TramoTransporte;
import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.Roles;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/**
 * Transporte de una cotizacion (general o de viguetas):
 *  - Interno CALCULADO: km x 2 x (precio combustible / km por litro + mantenimiento por km).
 *  - Interno MANUAL: monto ingresado.
 *  - EXTERNO: tarifa fija del destino, editable al cotizar. Minimo Bs 800; solo el
 *    administrador puede fijar un monto menor.
 */
@Service
public class Transporte {

    public static final BigDecimal MINIMO_EXTERNO = new BigDecimal("800.00");

    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;

    public Transporte(JdbcTemplate jdbc, BitacoraService bitacora) {
        this.jdbc = jdbc;
        this.bitacora = bitacora;
    }

    public record Resuelto(List<TramoResultado> tramos, BigDecimal total) {
    }

    public record Tarifa(Integer id, String destino, BigDecimal monto, boolean activo) {
    }

    public Resuelto resolver(List<TramoTransporte> solicitados, UsuarioAutenticado u) {
        List<TramoResultado> tramos = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        if (solicitados == null) {
            return new Resuelto(tramos, total);
        }
        for (TramoTransporte t : solicitados) {
            BigDecimal monto;
            switch (t.modo()) {
                case "CALCULADO" -> {
                    try {
                        monto = CalculadoraVigueta.transporte(t.km(), t.precioCombustible(), t.rendimientoKmLitro(),
                            t.mantenimientoKm());
                    } catch (IllegalArgumentException e) {
                        throw NegocioException.invalido(e.getMessage());
                    }
                    tramos.add(new TramoResultado("CALCULADO", t.descripcion(), monto, t.km(), t.precioCombustible(),
                        t.rendimientoKmLitro(), t.mantenimientoKm() == null ? BigDecimal.ZERO : t.mantenimientoKm(),
                        null));
                }
                case "EXTERNO" -> {
                    if (t.idTarifa() == null) {
                        throw NegocioException.invalido("Seleccione el destino del transporte externo");
                    }
                    Tarifa tarifa = tarifa(t.idTarifa());
                    monto = t.monto() == null ? tarifa.monto() : CalculadoraVigueta.m2(t.monto());
                    if (monto.compareTo(MINIMO_EXTERNO) < 0 && !Roles.esAdmin(u)) {
                        throw NegocioException.invalido("El transporte externo no puede ser menor a Bs 800");
                    }
                    if (monto.signum() <= 0) {
                        throw NegocioException.invalido("El monto del transporte externo debe ser mayor que cero");
                    }
                    tramos.add(new TramoResultado("EXTERNO", tarifa.destino(), monto, null, null, null, null,
                        tarifa.id()));
                }
                default -> {
                    if (t.monto() == null) {
                        throw NegocioException.invalido("Indique el monto del transporte");
                    }
                    monto = CalculadoraVigueta.m2(t.monto());
                    tramos.add(new TramoResultado("MANUAL", t.descripcion(), monto, null, null, null, null, null));
                }
            }
            total = total.add(monto);
        }
        return new Resuelto(tramos, total);
    }

    /* ---------------------- catalogo de tarifas ---------------------- */

    private Tarifa tarifa(Integer id) {
        List<Tarifa> r = jdbc.query(
            "SELECT id_tarifa, destino, monto, activo FROM triguero.tarifa_transporte WHERE id_tarifa = ? AND activo",
            (rs, i) -> new Tarifa(rs.getInt(1), rs.getString(2), rs.getBigDecimal(3), rs.getBoolean(4)), id);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Tarifa de transporte");
        }
        return r.get(0);
    }

    @Transactional(readOnly = true)
    public List<Tarifa> tarifas(boolean incluirInactivas) {
        return jdbc.query("SELECT id_tarifa, destino, monto, activo FROM triguero.tarifa_transporte"
                + (incluirInactivas ? "" : " WHERE activo") + " ORDER BY destino",
            (rs, i) -> new Tarifa(rs.getInt(1), rs.getString(2), rs.getBigDecimal(3), rs.getBoolean(4)));
    }

    @Transactional
    public Tarifa guardarTarifa(Integer id, String destino, BigDecimal monto, Boolean activo, UsuarioAutenticado autor) {
        if (monto == null || monto.compareTo(MINIMO_EXTERNO) < 0) {
            throw NegocioException.invalido("La tarifa de transporte externo debe ser de al menos Bs 800");
        }
        String d = destino == null ? "" : destino.trim();
        if (d.isEmpty()) {
            throw NegocioException.invalido("Indique el destino");
        }
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM triguero.tarifa_transporte WHERE lower(destino) = lower(?)"
            + (id == null ? "" : " AND id_tarifa <> " + id), Integer.class, d);
        if (dup != null && dup > 0) {
            throw NegocioException.conflicto("Ya existe una tarifa para " + d);
        }
        Integer nuevoId;
        if (id == null) {
            nuevoId = jdbc.queryForObject(
                "INSERT INTO triguero.tarifa_transporte (destino, monto) VALUES (?, ?) RETURNING id_tarifa",
                Integer.class, d, monto);
        } else {
            int n = jdbc.update("UPDATE triguero.tarifa_transporte SET destino = ?, monto = ?, activo = COALESCE(?, activo)"
                + " WHERE id_tarifa = ?", d, monto, activo, id);
            if (n == 0) {
                throw NegocioException.noEncontrado("Tarifa de transporte");
            }
            nuevoId = id;
        }
        bitacora.registrar(autor.id(), id == null ? "CREAR" : "MODIFICAR", "tarifa_transporte", nuevoId.longValue(),
            Map.of("destino", d, "monto", monto));
        return jdbc.queryForObject("SELECT id_tarifa, destino, monto, activo FROM triguero.tarifa_transporte"
                + " WHERE id_tarifa = ?",
            (rs, i) -> new Tarifa(rs.getInt(1), rs.getString(2), rs.getBigDecimal(3), rs.getBoolean(4)), nuevoId);
    }
}
