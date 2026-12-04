package bo.com.triguero.sistema.security;

/**
 * Roles del sistema (RBAC):
 *  ADMINISTRADOR  acceso total: configuracion, precios, usuarios y reportes.
 *  ASESOR         asesor comercial: monitoreo, cartera, pagos, cobros/adelantos y validacion de pedidos.
 *  VENDEDOR       solo cotizaciones y solicitudes de pedido; sin historial de ventas ni cobros.
 *  ALMACEN        recepcion de compras, despachos, ajustes y Kardex.
 */
public final class Roles {

    public static final String ADMIN = "ADMINISTRADOR";
    public static final String ASESOR = "ASESOR";
    public static final String VENDEDOR = "VENDEDOR";
    public static final String ALMACEN = "ALMACEN";

    private Roles() {
    }

    public static boolean esAdmin(UsuarioAutenticado u) {
        return u != null && ADMIN.equals(u.rol());
    }

    public static boolean esVendedor(UsuarioAutenticado u) {
        return u != null && VENDEDOR.equals(u.rol());
    }

    /** Administrador o asesor: pueden ver toda la cartera y procesar pagos. */
    public static boolean esGestion(UsuarioAutenticado u) {
        return u != null && (ADMIN.equals(u.rol()) || ASESOR.equals(u.rol()));
    }
}
