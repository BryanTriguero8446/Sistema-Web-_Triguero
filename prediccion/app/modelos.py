"""Modelos de pronostico.

En el Sprint 0 solo se implementa el pronostico ingenuo de referencia
(seccion 3.8.5): la venta proyectada es igual a la de la semana anterior.
Media movil, suavizamiento exponencial, regresion lineal y Random Forest se
incorporan en el Sprint 6 junto con la evaluacion (MAE, RMSE, R2, MASE).
"""

from datetime import timedelta
import math

from .schemas import PuntoProyectado, PuntoSerie


def pronostico_ingenuo(serie: list[PuntoSerie], horizonte: int) -> list[PuntoProyectado]:
    ordenada = sorted(serie, key=lambda p: p.semana_inicio)
    ultimo = ordenada[-1]
    valores = [p.cantidad_vendida for p in ordenada]

    # Desviacion de los errores del pronostico ingenuo de un paso, para el intervalo (RN-18).
    errores = [valores[i] - valores[i - 1] for i in range(1, len(valores))]
    sigma = (
        math.sqrt(sum(e * e for e in errores) / len(errores)) if errores else 0.0
    )

    resultado = []
    for h in range(1, horizonte + 1):
        inicio = ultimo.semana_inicio + timedelta(weeks=h)
        margen = 1.96 * sigma * math.sqrt(h)
        resultado.append(
            PuntoProyectado(
                periodo_inicio=inicio,
                periodo_fin=inicio + timedelta(days=6),
                cantidad_proyectada=round(ultimo.cantidad_vendida, 2),
                limite_inferior=round(max(0.0, ultimo.cantidad_vendida - margen), 2),
                limite_superior=round(ultimo.cantidad_vendida + margen, 2),
            )
        )
    return resultado
