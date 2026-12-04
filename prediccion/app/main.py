"""Servicio de prediccion de ventas - Distribuidora Triguero.

Se ejecuta como proceso independiente, accesible solo desde el backend.
El backend envia las series semanales (vista v_ventas_semanales) y guarda
el modelo y sus proyecciones en la base de datos.
Modelo usado: regresion lineal (ver modelos.py).
"""

import numpy as np
from fastapi import FastAPI, HTTPException

from .config import settings
from .modelos import ALGORITMO, PARAMETROS, evaluar, proyectar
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
    description="Proyeccion de la demanda semanal por producto con regresion lineal.",
    version="2.0.0",
)


@app.get("/salud")
def salud() -> dict:
    return {"servicio": "prediccion", "estado": "OK", "algoritmo": ALGORITMO, "min_semanas": settings.min_semanas}


@app.post("/proyecciones", response_model=RespuestaProyeccion)
def proyectar_producto(solicitud: SolicitudProyeccion) -> RespuestaProyeccion:
    """Proyecta un solo producto (sin evaluacion previa)."""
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
        algoritmo=ALGORITMO,
        proyecciones=proyectar(solicitud.serie, solicitud.horizonte),
    )


@app.post("/modelos/entrenar", response_model=RespuestaEntrenamiento)
def entrenar(solicitud: SolicitudEntrenamiento) -> RespuestaEntrenamiento:
    """Evalua la regresion lineal con las ultimas semanas reservadas (holdout) y proyecta."""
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
    ev = evaluar(arrays, solicitud.semanas_prueba)
    resultados = [
        ProyeccionProducto(
            id_producto=idp,
            proyecciones=proyectar(s.serie, solicitud.horizonte, ev.sigma_por_producto[idp]),
        )
        for idp, s in validas.items()
    ]
    m = ev.metricas
    return RespuestaEntrenamiento(
        algoritmo=ALGORITMO,
        semanas_prueba=solicitud.semanas_prueba,
        productos_evaluados=len(validas),
        omitidos=omitidos,
        metricas=[MetricaModelo(algoritmo=ALGORITMO, mae=m.mae, rmse=m.rmse, r2=m.r2, mase=m.mase,
                                parametros=PARAMETROS)],
        parametros=PARAMETROS,
        resultados=resultados,
    )
