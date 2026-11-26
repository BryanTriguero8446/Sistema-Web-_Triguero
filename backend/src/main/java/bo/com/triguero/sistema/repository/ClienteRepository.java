package bo.com.triguero.sistema.repository;

import java.util.List;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import bo.com.triguero.sistema.entity.Cliente;

public interface ClienteRepository extends JpaRepository<Cliente, Integer> {

    /** Busqueda por palabras en nombre, CI/NIT y telefono (ver ProductoRepository). */
    @Query("""
        select c from Cliente c
         where c.activo = true
           and lower(concat(c.nombre, ' ', coalesce(c.ciNit, ''), ' ', coalesce(c.telefono, ''))) like :p1
           and lower(concat(c.nombre, ' ', coalesce(c.ciNit, ''), ' ', coalesce(c.telefono, ''))) like :p2
           and lower(concat(c.nombre, ' ', coalesce(c.ciNit, ''), ' ', coalesce(c.telefono, ''))) like :p3
         order by c.tipoCliente desc, c.nombre
        """)
    List<Cliente> buscarActivos(@Param("p1") String p1, @Param("p2") String p2, @Param("p3") String p3,
                                Pageable pagina);
}
