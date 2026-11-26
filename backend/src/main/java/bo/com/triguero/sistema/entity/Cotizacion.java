package bo.com.triguero.sistema.entity;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;

@Entity
@Table(name = "cotizacion")
public class Cotizacion {

    public static final String PENDIENTE = "PENDIENTE";
    public static final String ACEPTADA = "ACEPTADA";
    public static final String RECHAZADA = "RECHAZADA";
    public static final String VENCIDA = "VENCIDA";
    public static final String CONVERTIDA = "CONVERTIDA";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id_cotizacion")
    private Integer id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "id_cliente")
    private Cliente cliente;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "id_usuario", nullable = false)
    private Usuario usuario;

    @Column(name = "nro_cotizacion", nullable = false, unique = true, length = 20)
    private String nroCotizacion;

    @Column(name = "fecha", nullable = false)
    private LocalDateTime fecha;

    @Column(name = "fecha_validez", nullable = false)
    private LocalDate fechaValidez;

    @Column(name = "total", nullable = false, precision = 14, scale = 2)
    private BigDecimal total;

    @Column(name = "estado", nullable = false, length = 15)
    private String estado = PENDIENTE;

    /** GENERAL (cotizador por medidas) o VIGUETAS (formato de prefabricados). */
    @Column(name = "tipo", nullable = false, length = 10)
    private String tipo = "GENERAL";

    public String getTipo() { return tipo; }
    public void setTipo(String tipo) { this.tipo = tipo; }

    @Column(name = "costo_transporte", nullable = false, precision = 12, scale = 2)
    private BigDecimal costoTransporte = BigDecimal.ZERO;

    /** Tramos de transporte en JSON (modo, km, combustible, rendimiento, mantenimiento, monto). */
    @org.hibernate.annotations.JdbcTypeCode(org.hibernate.type.SqlTypes.JSON)
    @Column(name = "detalle_transporte", columnDefinition = "jsonb")
    private String detalleTransporte;

    public BigDecimal getCostoTransporte() { return costoTransporte; }
    public void setCostoTransporte(BigDecimal costoTransporte) { this.costoTransporte = costoTransporte; }
    public String getDetalleTransporte() { return detalleTransporte; }
    public void setDetalleTransporte(String detalleTransporte) { this.detalleTransporte = detalleTransporte; }

    @OneToMany(mappedBy = "cotizacion", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("id")
    private List<DetalleCotizacion> detalles = new ArrayList<>();

    public void agregar(DetalleCotizacion d) {
        d.setCotizacion(this);
        detalles.add(d);
    }

    public Integer getId() { return id; }
    public Cliente getCliente() { return cliente; }
    public Usuario getUsuario() { return usuario; }
    public String getNroCotizacion() { return nroCotizacion; }
    public LocalDateTime getFecha() { return fecha; }
    public LocalDate getFechaValidez() { return fechaValidez; }
    public BigDecimal getTotal() { return total; }
    public String getEstado() { return estado; }
    public List<DetalleCotizacion> getDetalles() { return detalles; }

    public void setCliente(Cliente cliente) { this.cliente = cliente; }
    public void setUsuario(Usuario usuario) { this.usuario = usuario; }
    public void setNroCotizacion(String nroCotizacion) { this.nroCotizacion = nroCotizacion; }
    public void setFecha(LocalDateTime fecha) { this.fecha = fecha; }
    public void setFechaValidez(LocalDate fechaValidez) { this.fechaValidez = fechaValidez; }
    public void setTotal(BigDecimal total) { this.total = total; }
    public void setEstado(String estado) { this.estado = estado; }
}
