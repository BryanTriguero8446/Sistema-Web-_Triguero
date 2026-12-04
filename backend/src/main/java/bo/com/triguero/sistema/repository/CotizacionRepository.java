package bo.com.triguero.sistema.repository;

import java.time.LocalDateTime;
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

    /** Vigencia de 24 horas: las cotizaciones emitidas antes de :limite pasan a VENCIDA. */
    @Modifying
    @Query("""
        update Cotizacion c set c.estado = 'VENCIDA'
         where c.estado in ('PENDIENTE', 'ACEPTADA') and c.fecha < :limite
        """)
    int marcarVencidas(@Param("limite") LocalDateTime limite);
}
