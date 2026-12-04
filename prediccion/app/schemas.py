from datetime import date
from typing import Literal

from pydantic import BaseModel, Field


class PuntoSerie(BaseModel):
    semana_inicio: date
    cantidad_vendida: float = Field(ge=0)


class SolicitudProyeccion(BaseModel):
    id_producto: int
    horizonte: int = Field(default=4, ge=1, le=12, description="Semanas a proyectar")
    algoritmo: str = Field(default="INGENUO", description="Algoritmo a usar (ver /modelos/entrenar)")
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


Algoritmo = Literal["INGENUO", "MEDIA_MOVIL", "SUAVIZAMIENTO_EXP", "REGRESION_LINEAL", "RANDOM_FOREST"]


class SerieProducto(BaseModel):
    id_producto: int
    serie: list[PuntoSerie]


class SolicitudEntrenamiento(BaseModel):
    horizonte: int = Field(default=4, ge=1, le=12)
    semanas_prueba: int = Field(default=8, ge=2, le=26, description="Semanas reservadas para evaluar")
    series: list[SerieProducto]


class MetricaModelo(BaseModel):
    algoritmo: str
    mae: float
    rmse: float
    r2: float
    mase: float
    parametros: dict


class ProyeccionProducto(BaseModel):
    id_producto: int
    proyecciones: list[PuntoProyectado]


class RespuestaEntrenamiento(BaseModel):
    algoritmo: str
    granularidad: Literal["SEMANAL", "MENSUAL"] = "SEMANAL"
    semanas_prueba: int
    productos_evaluados: int
    omitidos: list[int]
    metricas: list[MetricaModelo]
    parametros: dict
    resultados: list[ProyeccionProducto]
