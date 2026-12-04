"""Servicio de prediccion de ventas - Distribuidora Triguero.

Se ejecuta como proceso independiente, accesible solo desde el backend.
El backend envia las series semanales (vista v_ventas_semanales) y guarda
el modelo elegido y sus proyecciones en la base de datos.
"""

import numpy as np
from fastapi import FastAPI, HTTPException

from .config import settings
from .modelos import ALGORITMOS, PARAMETROS, elegir, evaluar, proyectar
from .schemas import (
    MetricaModelo,
    ProyeccionProducto,
    RespuestaEntrenamiento,
    RespuestaProyeccion,
    SolicitudEntrenamiento,
    SolicitudProyeccion,
)

app = FastAPI(
    title="Servicio de prediccion - Distribuidora Triguero",
    version="1.0.0",
)


@app.get("/salud")
def salud() -> dict:
    return {"servicio": "prediccion", "estado": "OK", "algoritmos": ALGORITMOS, "min_semanas": settings.min_semanas}


@app.post("/proyecciones", response_model=RespuestaProyeccion)
def proyectar_producto(solicitud: SolicitudProyeccion) -> RespuestaProyeccion:
    if solicitud.algoritmo not in ALGORITMOS:
        raise HTTPException(status_code=422, detail=f"Algoritmo no valido: {solicitud.algoritmo}")
    if len(solicitud.serie) < settings.min_semanas:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Historial insuficiente: {len(solicitud.serie)} semanas; "
                f"se requieren al menos {settings.min_semanas}."
            ),
        )
    return RespuestaProyeccion(
        id_producto=solicitud.id_producto,
        algoritmo=solicitud.algoritmo,
        proyecciones=proyectar(solicitud.algoritmo, solicitud.serie, solicitud.horizonte),
    )


@app.post("/modelos/entrenar", response_model=RespuestaEntrenamiento)
def entrenar(solicitud: SolicitudEntrenamiento) -> RespuestaEntrenamiento:
    """Compara los algoritmos con un holdout, elige el mejor (menor MASE) y proyecta."""
    validas = {
        s.id_producto: s for s in solicitud.series if len(s.serie) >= settings.min_semanas
    }
    omitidos = [s.id_producto for s in solicitud.series if s.id_producto not in validas]
    if not validas:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Ningun producto tiene historial suficiente (minimo {settings.min_semanas} semanas)."
            ),
        )
    arrays = {
        idp: np.array([p.cantidad_vendida for p in sorted(s.serie, key=lambda p: p.semana_inicio)], dtype=float)
        for idp, s in validas.items()
    }
    evaluaciones = evaluar(arrays, solicitud.semanas_prueba)
    mejor = elegir(evaluaciones)
    resultados = [
        ProyeccionProducto(
            id_producto=idp,
            proyecciones=proyectar(mejor.algoritmo, s.serie, solicitud.horizonte, mejor.sigma_por_producto[idp]),
        )
        for idp, s in validas.items()
    ]
    return RespuestaEntrenamiento(
        algoritmo=mejor.algoritmo,
        semanas_prueba=solicitud.semanas_prueba,
        productos_evaluados=len(validas),
        omitidos=omitidos,
        metricas=[
            MetricaModelo(algoritmo=e.algoritmo, mae=e.metricas.mae, rmse=e.metricas.rmse, r2=e.metricas.r2,
                          mase=e.metricas.mase, parametros=PARAMETROS[e.algoritmo])
            for e in evaluaciones
        ],
        parametros=PARAMETROS[mejor.algoritmo],
        resultados=resultados,
    )
