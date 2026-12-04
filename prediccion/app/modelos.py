"""Modelo de pronostico de la demanda semanal: regresion lineal (seccion 3.8).

Para cada producto se ajusta una regresion lineal por minimos cuadrados que
estima la venta de una semana a partir de:

    x1 = numero de semana (t)                -> tendencia
    x2 = venta de la semana anterior (t-1)   -> inercia reciente
    x3 = venta de hace 2 semanas (t-2)
    x4 = venta de hace 4 semanas (t-4)       -> ciclo mensual
    x5 = promedio de las ultimas 4 semanas   -> nivel actual

    y_t = b0 + b1*x1 + b2*x2 + b3*x3 + b4*x4 + b5*x5

Evaluacion (holdout): las ultimas `prueba` semanas se ocultan, el modelo se
entrena con las anteriores y pronostica ese tramo; con esos errores se calculan
MAE, RMSE, R2 y MASE. Luego se vuelve a entrenar con toda la serie y se
proyecta el horizonte con un intervalo de confianza del 95 % (RN-18).
Para varias semanas hacia adelante el pronostico es recursivo: cada valor
proyectado se usa como "venta anterior" de la semana siguiente.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import timedelta

import numpy as np

from .schemas import PuntoProyectado, PuntoSerie

ALGORITMO = "REGRESION_LINEAL"
VENTANA = 4
RETARDOS = (1, 2, 4)
INICIO = max(RETARDOS + (VENTANA,))   # primera semana que tiene todos sus atributos
MIN_EJEMPLOS = 6                      # filas minimas para ajustar la regresion
PARAMETROS = {
    "modelo": "Regresion lineal (minimos cuadrados)",
    "atributos": ["semana", "venta t-1", "venta t-2", "venta t-4", "promedio 4 semanas"],
    "retardos": list(RETARDOS),
    "media_movil": VENTANA,
    "confianza": 0.95,
}


# --------------------------------------------------------------------------- #
# Regresion lineal
# --------------------------------------------------------------------------- #

def atributos(y: np.ndarray, t: int) -> list[float]:
    """Atributos para pronosticar la semana t usando solo la historia y[:t]."""
    return [float(t)] + [float(y[t - r]) for r in RETARDOS] + [float(y[t - VENTANA:t].mean())]


def ajustar(y: np.ndarray):
    """Ajusta la regresion lineal con todas las semanas que tienen sus atributos completos."""
    from sklearn.linear_model import LinearRegression

    X = np.array([atributos(y, t) for t in range(INICIO, len(y))])
    objetivo = y[INICIO:]
    return LinearRegression().fit(X, objetivo)


def pronosticar(y: np.ndarray, h: int) -> np.ndarray:
    """Pronostica h semanas. Cada valor proyectado alimenta la semana siguiente."""
    if len(y) - INICIO < MIN_EJEMPLOS:
        # Historia demasiado corta para ajustar: se usa el promedio reciente.
        return np.repeat(y[-VENTANA:].mean(), h)
    modelo = ajustar(y)
    historia = list(y)
    salida = []
    for _ in range(h):
        arr = np.asarray(historia)
        valor = max(0.0, float(modelo.predict(np.array([atributos(arr, len(arr))]))[0]))   # no hay ventas negativas
        salida.append(valor)
        historia.append(valor)
    return np.array(salida)


# --------------------------------------------------------------------------- #
# Metricas
# --------------------------------------------------------------------------- #

@dataclass
class Metricas:
    mae: float
    rmse: float
    r2: float
    mase: float


def metricas(reales: np.ndarray, pronos: np.ndarray, escala: float) -> Metricas:
    err = reales - pronos
    mae = float(np.mean(np.abs(err)))
    rmse = float(math.sqrt(np.mean(err ** 2)))
    ss_tot = float(np.sum((reales - reales.mean()) ** 2))
    r2 = 1.0 - float(np.sum(err ** 2)) / ss_tot if ss_tot > 0 else 0.0
    mase = mae / escala if escala > 0 else 9999.0
    return Metricas(round(mae, 4), round(rmse, 4), round(max(-9.9999, r2), 4), round(mase, 4))


def escala_mase(entrenamiento: np.ndarray) -> float:
    """Cambio medio de una semana a la siguiente dentro del entrenamiento."""
    if len(entrenamiento) < 2:
        return 0.0
    return float(np.mean(np.abs(np.diff(entrenamiento))))


# --------------------------------------------------------------------------- #
# Evaluacion y proyeccion
# --------------------------------------------------------------------------- #

@dataclass
class Evaluacion:
    metricas: Metricas
    sigma_por_producto: dict[int, float]


def evaluar(series: dict[int, np.ndarray], prueba: int) -> Evaluacion:
    """Oculta las ultimas `prueba` semanas de cada producto y mide el error al pronosticarlas."""
    reales, pronos, escalas, sigmas = [], [], [], {}
    for idp, y in series.items():
        entrenamiento, control = y[:-prueba], y[-prueba:]
        p = pronosticar(entrenamiento, prueba)
        reales.append(control)
        pronos.append(p)
        escalas.append(escala_mase(entrenamiento))
        sigmas[idp] = float(np.sqrt(np.mean((control - p) ** 2)))   # error tipico del producto
    r = np.concatenate(reales)
    pr = np.concatenate(pronos)
    positivas = [e for e in escalas if e > 0]
    escala = float(np.mean(positivas)) if positivas else 0.0
    return Evaluacion(metricas(r, pr, escala), sigmas)


def proyectar(serie: list[PuntoSerie], horizonte: int, sigma: float | None = None) -> list[PuntoProyectado]:
    ordenada = sorted(serie, key=lambda p: p.semana_inicio)
    y = np.array([p.cantidad_vendida for p in ordenada], dtype=float)
    valores = pronosticar(y, horizonte)
    if sigma is None:
        # Sin evaluacion previa: variacion tipica de una semana a la siguiente.
        sigma = float(np.sqrt(np.mean(np.diff(y) ** 2))) if len(y) > 1 else 0.0
    ultimo = ordenada[-1].semana_inicio
    salida = []
    for h in range(1, horizonte + 1):
        inicio = ultimo + timedelta(weeks=h)
        centro = max(0.0, float(valores[h - 1]))
        # Intervalo del 95 %: 1,96 desviaciones; se ensancha con la distancia (raiz de h).
        margen = 1.96 * sigma * math.sqrt(h)
        salida.append(PuntoProyectado(
            periodo_inicio=inicio,
            periodo_fin=inicio + timedelta(days=6),
            cantidad_proyectada=round(centro, 2),
            limite_inferior=round(max(0.0, centro - margen), 2),
            limite_superior=round(centro + margen, 2),
        ))
    return salida
