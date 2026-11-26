"""Servicio de prediccion de ventas - Distribuidora Triguero.

Se ejecuta como proceso independiente, accesible solo desde el backend.
"""

from fastapi import FastAPI, HTTPException

from .config import settings
from .modelos import pronostico_ingenuo
from .schemas import RespuestaProyeccion, SolicitudProyeccion

app = FastAPI(
    title="Servicio de prediccion - Distribuidora Triguero",
    version="0.1.0",
)


@app.get("/salud")
def salud() -> dict:
    return {"servicio": "prediccion", "estado": "OK"}


@app.post("/proyecciones", response_model=RespuestaProyeccion)
def proyectar(solicitud: SolicitudProyeccion) -> RespuestaProyeccion:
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
        algoritmo="INGENUO",
        proyecciones=pronostico_ingenuo(solicitud.serie, solicitud.horizonte),
    )


@app.post("/modelos/entrenar", status_code=501)
def entrenar() -> dict:
    raise HTTPException(status_code=501, detail="Entrenamiento disponible en el Sprint 6.")
