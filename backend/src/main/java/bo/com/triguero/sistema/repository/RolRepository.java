package bo.com.triguero.sistema.repository;

import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import bo.com.triguero.sistema.entity.Rol;

public interface RolRepository extends JpaRepository<Rol, Integer> {

    Optional<Rol> findByNombre(String nombre);
}
