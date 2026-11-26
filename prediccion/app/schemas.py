from datetime import date
from typing import Literal

from pydantic import BaseModel, Field


class PuntoSerie(BaseModel):
    semana_inicio: date
    cantidad_vendida: float = Field(ge=0)


class SolicitudProyeccion(BaseModel):
    id_producto: int
    horizonte: int = Field(default=4, ge=1, le=12, description="Semanas a proyectar")
    serie: list[PuntoSerie] = Field(description="Ventas semanales (vista v_ventas_semanales)")


class PuntoProyectado(BaseModel):
    periodo_inicio: date
    periodo_fin: date
    cantidad_proyectada: float
    limite_inferior: float
    limite_superior: float


class RespuestaProyeccion(BaseModel):
    id_producto: int
    algoritmo: str
    granularidad: Literal["SEMANAL", "MENSUAL"] = "SEMANAL"
    proyecciones: list[PuntoProyectado]
