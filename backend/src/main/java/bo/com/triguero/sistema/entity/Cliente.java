package bo.com.triguero.sistema.entity;

import java.math.BigDecimal;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "cliente")
public class Cliente {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id_cliente")
    private Integer id;

    @Column(name = "tipo_cliente", nullable = false, length = 10)
    private String tipoCliente = "EVENTUAL";

    @Column(name = "nombre", nullable = false, length = 120)
    private String nombre;

    @Column(name = "ci_nit", length = 20)
    private String ciNit;

    @Column(name = "telefono", length = 20)
    private String telefono;

    @Column(name = "direccion", length = 200)
    private String direccion;

    @Column(name = "destino_habitual", length = 100)
    private String destinoHabitual;

    @Column(name = "credito_habilitado", nullable = false)
    private boolean creditoHabilitado;

    @Column(name = "dias_credito", nullable = false)
    private Short diasCredito = 3;

    @Column(name = "limite_credito", precision = 12, scale = 2)
    private BigDecimal limiteCredito = BigDecimal.ZERO;

    @Column(name = "activo", nullable = false)
    private boolean activo = true;

    public Integer getId() { return id; }
    public String getTipoCliente() { return tipoCliente; }
    public String getNombre() { return nombre; }
    public String getCiNit() { return ciNit; }
    public String getTelefono() { return telefono; }
    public String getDireccion() { return direccion; }
    public String getDestinoHabitual() { return destinoHabitual; }
    public boolean isCreditoHabilitado() { return creditoHabilitado; }
    public Short getDiasCredito() { return diasCredito; }
    public BigDecimal getLimiteCredito() { return limiteCredito; }
    public boolean isActivo() { return activo; }

    public void setTipoCliente(String tipoCliente) { this.tipoCliente = tipoCliente; }
    public void setNombre(String nombre) { this.nombre = nombre; }
    public void setCiNit(String ciNit) { this.ciNit = ciNit; }
    public void setTelefono(String telefono) { this.telefono = telefono; }
    public void setDireccion(String direccion) { this.direccion = direccion; }
}
