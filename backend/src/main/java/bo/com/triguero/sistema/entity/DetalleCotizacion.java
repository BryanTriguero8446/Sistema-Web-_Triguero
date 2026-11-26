package bo.com.triguero.sistema.entity;

import java.math.BigDecimal;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

@Entity
@Table(name = "detalle_cotizacion")
public class DetalleCotizacion {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id_detalle_cotizacion")
    private Integer id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "id_cotizacion", nullable = false)
    private Cotizacion cotizacion;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "id_producto", nullable = false)
    private Producto producto;

    @Column(name = "tipo_medida", nullable = false, length = 10)
    private String tipoMedida;

    @Column(name = "medida_solicitada", precision = 12, scale = 2)
    private BigDecimal medidaSolicitada;

    @Column(name = "cantidad", nullable = false, precision = 12, scale = 2)
    private BigDecimal cantidad;

    @Column(name = "precio_unitario", nullable = false, precision = 12, scale = 2)
    private BigDecimal precioUnitario;

    @Column(name = "subtotal", nullable = false, precision = 14, scale = 2)
    private BigDecimal subtotal;

    public Integer getId() { return id; }
    public Cotizacion getCotizacion() { return cotizacion; }
    public Producto getProducto() { return producto; }
    public String getTipoMedida() { return tipoMedida; }
    public BigDecimal getMedidaSolicitada() { return medidaSolicitada; }
    public BigDecimal getCantidad() { return cantidad; }
    public BigDecimal getPrecioUnitario() { return precioUnitario; }
    public BigDecimal getSubtotal() { return subtotal; }

    void setCotizacion(Cotizacion cotizacion) { this.cotizacion = cotizacion; }
    public void setProducto(Producto producto) { this.producto = producto; }
    public void setTipoMedida(String tipoMedida) { this.tipoMedida = tipoMedida; }
    public void setMedidaSolicitada(BigDecimal medidaSolicitada) { this.medidaSolicitada = medidaSolicitada; }
    public void setCantidad(BigDecimal cantidad) { this.cantidad = cantidad; }
    public void setPrecioUnitario(BigDecimal precioUnitario) { this.precioUnitario = precioUnitario; }
    public void setSubtotal(BigDecimal subtotal) { this.subtotal = subtotal; }
}
