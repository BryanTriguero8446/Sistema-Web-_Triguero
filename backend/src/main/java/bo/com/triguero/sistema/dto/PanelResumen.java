package bo.com.triguero.sistema.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Datos del panel principal (Tabla 46 y seccion 4.8.5). */
public record PanelResumen(
    LocalDate fecha,
    VentasDia ventasHoy,
    VentasDia ventasAyer,
    CuentasVencidas cuentasVencidas,
    TipoCambioVigente tipoCambio,
    List<VentaDiaria> ventasUltimos7Dias,
    List<AlertaStock> alertasStock,
    List<DemandaProyectada> demandaProyectada,
    Comercial comercial,
    Despachos despachos,
    List<Deuda> deudas) {

    /** Entregas pendientes (programadas o en ruta) y pedidos validados aun sin programar. */
    public record Despachos(int programados, int enRuta, int atrasados, int porProgramar,
                            List<DespachoPendiente> proximos) {
    }

    public record DespachoPendiente(int id, String nroPedido, String cliente, LocalDate fechaProgramada,
                                    String destino, String estado, boolean atrasado) {
    }

    /** Clientes con saldo pendiente en pedidos (deuda), de mayor a menor. */
    public record Deuda(int idCliente, String cliente, String telefono, int pedidos, BigDecimal saldo,
                        LocalDate desde) {
    }

    /** Cotizaciones y pedidos: del propio vendedor o de toda la empresa (admin/asesor). */
    public record Comercial(int cotizacionesHoy, BigDecimal montoCotizadoHoy, int cotizacionesPendientes,
                            int pedidosPorValidar, BigDecimal saldoPedidos) {
    }

    public record VentasDia(int cantidad, BigDecimal total, BigDecimal utilidad) {
    }

    public record CuentasVencidas(int cantidad, int clientes, BigDecimal saldo) {
    }

    public record TipoCambioVigente(LocalDate fecha, BigDecimal valorCompra, BigDecimal valorVenta,
                                    String fuente, BigDecimal valorAnterior) {
    }

    public record VentaDiaria(LocalDate fecha, BigDecimal total, BigDecimal utilidad) {
    }

    public record AlertaStock(int idProducto, String codigo, String nombre, String unidad,
                              BigDecimal stockActual, BigDecimal stockMinimo) {
    }

    public record DemandaProyectada(int idProducto, String nombre, String unidad, LocalDate periodoInicio,
                                    BigDecimal cantidadProyectada, BigDecimal limiteInferior,
                                    BigDecimal limiteSuperior, BigDecimal stockActual) {
    }
}
