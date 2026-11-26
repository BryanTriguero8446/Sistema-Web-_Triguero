package bo.com.triguero.sistema.repository;

import java.time.LocalDate;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import bo.com.triguero.sistema.entity.Cotizacion;

public interface CotizacionRepository extends JpaRepository<Cotizacion, Integer> {

    @Query("""
        select distinct c from Cotizacion c
          left join fetch c.cliente
          join fetch c.usuario
          left join fetch c.detalles d
          left join fetch d.producto p
          left join fetch p.unidad
         where c.id = :id
        """)
    Optional<Cotizacion> conDetalle(@Param("id") Integer id);

    /** RN-13: las cotizaciones sin convertir pasan a VENCIDA al pasar su fecha de validez. */
    @Modifying
    @Query("""
        update Cotizacion c set c.estado = 'VENCIDA'
         where c.estado in ('PENDIENTE', 'ACEPTADA') and c.fechaValidez < :hoy
        """)
    int marcarVencidas(@Param("hoy") LocalDate hoy);
}
