package bo.com.triguero.sistema;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class SistemaTrigueroApplication {

    public static void main(String[] args) {
        SpringApplication.run(SistemaTrigueroApplication.class, args);
    }
}
