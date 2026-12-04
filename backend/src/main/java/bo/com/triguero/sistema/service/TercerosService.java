package bo.com.triguero.sistema.service;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bo.com.triguero.sistema.dto.CotizacionDtos.Pagina;
import bo.com.triguero.sistema.exception.NegocioException;
import bo.com.triguero.sistema.security.UsuarioAutenticado;

/**
 * Clientes y proveedores.
 *  - Credito solo para clientes fijos, con plazo maximo de 3 dias (RN-10).
 *  - Un cliente eventual con mas de 4 compras (pedidos validados) pasa
 *    automaticamente a cliente FIJO (frecuente).
 */
@Service
public class TercerosService {

    /** Mas de este numero de compras convierte al cliente en frecuente (FIJO). */
    public static final int COMPRAS_FRECUENTE = 4;

    private final JdbcTemplate jdbc;
    private final BitacoraService bitacora;

    public TercerosService(JdbcTemplate jdbc, BitacoraService bitacora) {
        this.jdbc = jdbc;
        this.bitacora = bitacora;
    }

    /* =============================== clientes =============================== */

    public record ClienteFicha(Integer id, String tipoCliente, String nombre, String ciNit, String telefono,
                               String direccion, String destinoHabitual, boolean creditoHabilitado, int diasCredito,
                               BigDecimal limiteCredito, boolean activo, int compras, BigDecimal saldoPendiente,
                               LocalDateTime ultimaCompra) {
    }

    public record ClienteForm(String tipoCliente, String nombre, String ciNit, String telefono, String direccion,
                              String destinoHabitual, Boolean creditoHabilitado, Integer diasCredito,
                              BigDecimal limiteCredito, Boolean activo) {
    }

    private static final String SELECT_CLIENTE = """
        SELECT c.id_cliente, c.tipo_cliente, c.nombre, c.ci_nit, c.telefono, c.direccion, c.destino_habitual,
               c.credito_habilitado, c.dias_credito, COALESCE(c.limite_credito, 0), c.activo,
               (SELECT COUNT(*) FROM triguero.pedido p WHERE p.id_cliente = c.id_cliente AND p.estado = 'VALIDADO')::int,
               (SELECT COALESCE(SUM(p.saldo), 0) FROM triguero.pedido p
                 WHERE p.id_cliente = c.id_cliente AND p.estado <> 'ANULADO'),
               (SELECT MAX(p.fecha_validacion) FROM triguero.pedido p
                 WHERE p.id_cliente = c.id_cliente AND p.estado = 'VALIDADO')
          FROM triguero.cliente c
        """;

    private static ClienteFicha cliente(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new ClienteFicha(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5),
            rs.getString(6), rs.getString(7), rs.getBoolean(8), rs.getInt(9), rs.getBigDecimal(10), rs.getBoolean(11),
            rs.getInt(12), rs.getBigDecimal(13), rs.getObject(14, LocalDateTime.class));
    }

    @Transactional(readOnly = true)
    public Pagina<ClienteFicha> listarClientes(String q, String tipo, boolean inactivos, int pagina, int tamanio) {
        int tam = Math.min(Math.max(tamanio, 1), 100);
        int pag = Math.max(pagina, 0);
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> args = new ArrayList<>();
        if (!inactivos) {
            where.append(" AND c.activo");
        }
        if (tipo != null && !tipo.isBlank()) {
            if (!Set.of("FIJO", "EVENTUAL").contains(tipo)) {
                throw NegocioException.invalido("Tipo no valido: " + tipo);
            }
            where.append(" AND c.tipo_cliente = ?");
            args.add(tipo);
        }
        if (q != null && !q.isBlank()) {
            where.append(" AND lower(c.nombre || ' ' || COALESCE(c.ci_nit, '') || ' ' || COALESCE(c.telefono, '')) LIKE ?");
            args.add("%" + q.trim().toLowerCase(Locale.ROOT) + "%");
        }
        Long total = jdbc.queryForObject("SELECT COUNT(*) FROM triguero.cliente c" + where, Long.class, args.toArray());
        List<Object> a = new ArrayList<>(args);
        a.add(tam);
        a.add((long) pag * tam);
        List<ClienteFicha> filas = jdbc.query(SELECT_CLIENTE + where
            + " ORDER BY c.activo DESC, c.tipo_cliente DESC, c.nombre LIMIT ? OFFSET ?", (rs, i) -> cliente(rs), a.toArray());
        return new Pagina<>(filas, total == null ? 0 : total, pag, tam);
    }

    @Transactional(readOnly = true)
    public ClienteFicha cliente(Integer id) {
        List<ClienteFicha> r = jdbc.query(SELECT_CLIENTE + " WHERE c.id_cliente = ?", (rs, i) -> cliente(rs), id);
        if (r.isEmpty()) {
            throw NegocioException.noEncontrado("Cliente");
        }
        return r.get(0);
    }

    @Transactional
    public ClienteFicha guardarCliente(Integer id, ClienteForm f, UsuarioAutenticado autor) {
        String tipo = f.tipoCliente() == null ? "EVENTUAL" : f.tipoCliente();
        if (!Set.of("FIJO", "EVENTUAL").contains(tipo)) {
            throw NegocioException.invalido("Tipo de cliente no valido");
        }
        if (f.nombre() == null || f.nombre().isBlank()) {
            throw NegocioException.invalido("Ingrese el nombre o razon social");
        }
        String ciNit = vacio(f.ciNit());
        if (ciNit != null) {
            Integer dup = jdbc.queryForObject(
                "SELECT COUNT(*) FROM triguero.cliente WHERE upper(ci_nit) = upper(?) AND id_cliente <> COALESCE(?, -1)",
                Integer.class, ciNit, id);
            if (dup != null && dup > 0) {
                throw NegocioException.conflicto("Ya existe un cliente con el CI/NIT " + ciNit);
            }
        }
        boolean credito = Boolean.TRUE.equals(f.creditoHabilitado());
        int dias = f.diasCredito() == null ? 3 : f.diasCredito();
        BigDecimal limite = f.limiteCredito() == null ? BigDecimal.ZERO : f.limiteCredito();
        if (credito && !"FIJO".equals(tipo)) {
            throw NegocioException.invalido("Solo los clientes fijos pueden tener credito (RN-10)");
        }
        if (dias < 0 || dias > 3) {
            throw NegocioException.invalido("El plazo de credito es de 0 a 3 dias (RN-10)");
        }
        if (limite.signum() < 0) {
            throw NegocioException.invalido("El limite de credito no puede ser negativo");
        }
        if (credito && limite.signum() == 0) {
            throw NegocioException.invalido("Indique el limite de credito del cliente");
        }
        Object[] valores = {tipo, f.nombre().trim(), vacio(f.ciNit()), vacio(f.telefono()), vacio(f.direccion()),
            vacio(f.destinoHabitual()), credito, dias, limite, f.activo() == null || f.activo()};
        Integer nuevo;
        if (id == null) {
            nuevo = jdbc.queryForObject("""
                INSERT INTO triguero.cliente (tipo_cliente, nombre, ci_nit, telefono, direccion, destino_habitual,
                                              credito_habilitado, dias_credito, limite_credito, activo)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id_cliente
                """, Integer.class, valores);
        } else {
            cliente(id);
            List<Object> a = new ArrayList<>(java.util.Arrays.asList(valores));
            a.add(id);
            jdbc.update("""
                UPDATE triguero.cliente SET tipo_cliente = ?, nombre = ?, ci_nit = ?, telefono = ?, direccion = ?,
                       destino_habitual = ?, credito_habilitado = ?, dias_credito = ?, limite_credito = ?, activo = ?
                 WHERE id_cliente = ?
                """, a.toArray());
            nuevo = id;
        }
        bitacora.registrar(autor.id(), id == null ? "CREAR" : "MODIFICAR", "cliente", nuevo.longValue(),
            Map.of("nombre", f.nombre().trim(), "tipo", tipo, "credito", credito, "limite", limite));
        return cliente(nuevo);
    }

    /**
     * Cliente frecuente: con mas de 4 compras (pedidos validados) un cliente
     * EVENTUAL pasa a FIJO. Devuelve true si se promovio.
     */
    @Transactional
    public boolean promoverSiEsFrecuente(Integer idCliente, Integer idUsuario) {
        Integer compras = jdbc.queryForObject(
            "SELECT COUNT(*) FROM triguero.pedido WHERE id_cliente = ? AND estado = 'VALIDADO'", Integer.class, idCliente);
        if (compras == null || compras <= COMPRAS_FRECUENTE) {
            return false;
        }
        int n = jdbc.update(
            "UPDATE triguero.cliente SET tipo_cliente = 'FIJO' WHERE id_cliente = ? AND tipo_cliente = 'EVENTUAL'",
            idCliente);
        if (n > 0) {
            bitacora.registrar(idUsuario, "MODIFICAR", "cliente", idCliente.longValue(),
                Map.of("accion", "CLIENTE_FRECUENTE", "compras", compras, "tipoNuevo", "FIJO"));
        }
        return n > 0;
    }

    /* =============================== proveedores =============================== */

    public record ProveedorFila(Integer id, String razonSocial, String nit, String tipo, String contacto,
                                String telefono, String direccion, String monedaHabitual, boolean activo) {
    }

    public record ProveedorForm(String razonSocial, String nit, String tipo, String contacto, String telefono,
                                String direccion, String monedaHabitual, Boolean activo) {
    }

    @Transactional(readOnly = true)
    public List<ProveedorFila> listarProveedores(String q, boolean inactivos) {
        String patron = "%" + (q == null ? "" : q.trim().toLowerCase(Locale.ROOT)) + "%";
        return jdbc.query("""
            SELECT id_proveedor, razon_social, nit, tipo, contacto, telefono, direccion, moneda_habitual, activo
              FROM triguero.proveedor
             WHERE (? OR activo)
               AND lower(razon_social || ' ' || COALESCE(nit, '') || ' ' || COALESCE(contacto, '')) LIKE ?
             ORDER BY activo DESC, razon_social
            """, (rs, i) -> new ProveedorFila(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getString(4),
            rs.getString(5), rs.getString(6), rs.getString(7), rs.getString(8), rs.getBoolean(9)), inactivos, patron);
    }

    @Transactional
    public ProveedorFila guardarProveedor(Integer id, ProveedorForm f, UsuarioAutenticado autor) {
        if (f.razonSocial() == null || f.razonSocial().isBlank()) {
            throw NegocioException.invalido("Ingrese la razon social");
        }
        String tipo = f.tipo() == null ? "FABRICA" : f.tipo();
        String moneda = f.monedaHabitual() == null ? "BOB" : f.monedaHabitual();
        if (!Set.of("FABRICA", "IMPORTADORA").contains(tipo) || !Set.of("BOB", "USD").contains(moneda)) {
            throw NegocioException.invalido("Tipo o moneda no validos");
        }
        String nit = vacio(f.nit());
        if (nit != null) {
            Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM triguero.proveedor WHERE nit = ? AND id_proveedor <> ?",
                Integer.class, nit, id == null ? -1 : id);
            if (dup != null && dup > 0) {
                throw NegocioException.conflicto("Ya existe un proveedor con el NIT " + nit);
            }
        }
        Object[] v = {f.razonSocial().trim(), nit, tipo, vacio(f.contacto()), vacio(f.telefono()), vacio(f.direccion()),
            moneda, f.activo() == null || f.activo()};
        Integer nuevo;
        if (id == null) {
            nuevo = jdbc.queryForObject("""
                INSERT INTO triguero.proveedor (razon_social, nit, tipo, contacto, telefono, direccion, moneda_habitual, activo)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id_proveedor
                """, Integer.class, v);
        } else {
            List<Object> a = new ArrayList<>(List.of(v));
            a.add(id);
            if (jdbc.update("""
                UPDATE triguero.proveedor SET razon_social = ?, nit = ?, tipo = ?, contacto = ?, telefono = ?, direccion = ?,
                       moneda_habitual = ?, activo = ? WHERE id_proveedor = ?
                """, a.toArray()) == 0) {
                throw NegocioException.noEncontrado("Proveedor");
            }
            nuevo = id;
        }
        bitacora.registrar(autor.id(), id == null ? "CREAR" : "MODIFICAR", "proveedor", nuevo.longValue(),
            Map.of("razonSocial", f.razonSocial().trim()));
        return listarProveedores("", true).stream().filter(p -> p.id().equals(nuevo)).findFirst().orElseThrow();
    }

    static String vacio(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
