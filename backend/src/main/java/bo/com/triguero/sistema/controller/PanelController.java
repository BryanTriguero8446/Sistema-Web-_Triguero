package bo.com.triguero.sistema.controller;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import bo.com.triguero.sistema.dto.PanelResumen;
import bo.com.triguero.sistema.service.PanelService;

@RestController
@RequestMapping("/api/v1/panel")
public class PanelController {

    private final PanelService panel;

    public PanelController(PanelService panel) {
        this.panel = panel;
    }

    /** Indicadores del dia, alertas de stock, tipo de cambio vigente y demanda proyectada. */
    @GetMapping("/resumen")
    public PanelResumen resumen() {
        return panel.resumen(bo.com.triguero.sistema.security.UsuarioActual.obtener());
    }
}
