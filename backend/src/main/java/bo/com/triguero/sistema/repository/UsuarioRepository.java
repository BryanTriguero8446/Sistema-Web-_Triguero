package bo.com.triguero.sistema.repository;

import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

import bo.com.triguero.sistema.entity.Usuario;

public interface UsuarioRepository extends JpaRepository<Usuario, Integer> {

    Optional<Usuario> findByUsernameIgnoreCase(String username);
}
