package bo.com.triguero.sistema.repository;

import java.util.Collection;
import java.util.List;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import bo.com.triguero.sistema.entity.Producto;

public interface ProductoRepository extends JpaRepository<Producto, Integer> {

    /**
     * Busqueda por palabras: cada patron (hasta tres) debe aparecer en el nombre,
     * el codigo o la marca, en cualquier orden ("fierro 12" encuentra
     * "Fierro corrugado 12 mm"). Un patron vacio es '%%'.
     */
    @Query("""
        select p from Producto p join fetch p.unidad join fetch p.categoria
         where p.activo = true
           and lower(concat(p.nombre, ' ', p.codigo, ' ', coalesce(p.marca, ''))) like :p1
           and lower(concat(p.nombre, ' ', p.codigo, ' ', coalesce(p.marca, ''))) like :p2
           and lower(concat(p.nombre, ' ', p.codigo, ' ', coalesce(p.marca, ''))) like :p3
         order by p.nombre
        """)
    List<Producto> buscarActivos(@Param("p1") String p1, @Param("p2") String p2, @Param("p3") String p3,
                                 Pageable pagina);

    @Query("select p from Producto p join fetch p.unidad where p.id in :ids")
    List<Producto> conUnidad(@Param("ids") Collection<Integer> ids);
}
