package bo.com.triguero.sistema.entity;

import java.math.BigDecimal;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

/**
 * Producto del catalogo. stock_actual y costo_promedio no se escriben desde
 * JPA: solo las funciones del Kardex los actualizan (seccion 4.3.7).
 */
@Entity
@Table(name = "producto")
public class Producto {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id_producto")
    private Integer id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "id_categoria", nullable = false)
    private Categoria categoria;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "id_unidad", nullable = false)
    private UnidadMedida unidad;

    @Column(name = "codigo", nullable = false, unique = true, length = 20)
    private String codigo;

    @Column(name = "nombre", nullable = false, length = 100)
    private String nombre;

    @Column(name = "marca", length = 50)
    private String marca;

    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "moneda_referencia", nullable = false, length = 3)
    private String monedaReferencia = "BOB";

    @Column(name = "afectado_tc", nullable = false)
    private boolean afectadoTc;

    @Column(name = "stock_actual", nullable = false, precision = 12, scale = 2, insertable = false, updatable = false)
    private BigDecimal stockActual;

    @Column(name = "stock_minimo", nullable = false, precision = 12, scale = 2)
    private BigDecimal stockMinimo = BigDecimal.ZERO;

    @Column(name = "costo_promedio", nullable = false, precision = 12, scale = 4, insertable = false, updatable = false)
    private BigDecimal costoPromedio;

    @Column(name = "costo_reposicion", precision = 12, scale = 4)
    private BigDecimal costoReposicion;

    @Column(name = "margen_utilidad", nullable = false, precision = 5, scale = 2)
    private BigDecimal margenUtilidad = BigDecimal.ZERO;

    @Column(name = "precio_venta", nullable = false, precision = 12, scale = 2)
    private BigDecimal precioVenta = BigDecimal.ZERO;

    @Column(name = "rendimiento", precision = 10, scale = 4)
    private BigDecimal rendimiento;

    @Column(name = "tipo_medida", length = 10)
    private String tipoMedida;

    @Column(name = "activo", nullable = false)
    private boolean activo = true;

    public Integer getId() { return id; }
    public Categoria getCategoria() { return categoria; }
    public UnidadMedida getUnidad() { return unidad; }
    public String getCodigo() { return codigo; }
    public String getNombre() { return nombre; }
    public String getMarca() { return marca; }
    public String getMonedaReferencia() { return monedaReferencia; }
    public boolean isAfectadoTc() { return afectadoTc; }
    public BigDecimal getStockActual() { return stockActual; }
    public BigDecimal getStockMinimo() { return stockMinimo; }
    public BigDecimal getCostoPromedio() { return costoPromedio; }
    public BigDecimal getCostoReposicion() { return costoReposicion; }
    public BigDecimal getMargenUtilidad() { return margenUtilidad; }
    public BigDecimal getPrecioVenta() { return precioVenta; }
    public BigDecimal getRendimiento() { return rendimiento; }
    public String getTipoMedida() { return tipoMedida; }
    public boolean isActivo() { return activo; }
}
