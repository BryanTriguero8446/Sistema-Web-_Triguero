"""Modelos de pronostico de la demanda semanal (seccion 3.8).

Se comparan cinco algoritmos con una evaluacion fuera de muestra (holdout):
las ultimas `prueba` semanas de cada producto se reservan, cada modelo se
entrena con las anteriores y pronostica ese tramo. Las metricas (MAE, RMSE,
R2 y MASE) se calculan sobre todos los productos juntos y se elige el modelo
con menor MASE (desempate por RMSE). Luego el modelo elegido se vuelve a
entrenar con toda la serie de cada producto para proyectar el horizonte, con
un intervalo de confianza del 95 % (RN-18).

  - INGENUO:              la venta de la semana anterior (linea base).
  - MEDIA_MOVIL:          promedio de las ultimas 4 semanas.
  - SUAVIZAMIENTO_EXP:    Holt (tendencia amortiguada) o simple si la serie es corta.
  - REGRESION_LINEAL:     tendencia + retardos (1, 2, 4 semanas) y media movil.
  - RANDOM_FOREST:        mismos atributos con un bosque aleatorio.
"""

from __future__ import annotations

import math
import warnings
from dataclasses import dataclass
from datetime import timedelta
from typing import Callable

import numpy as np

from .schemas import PuntoProyectado, PuntoSerie

ALGORITMOS = ["INGENUO", "MEDIA_MOVIL", "SUAVIZAMIENTO_EXP", "REGRESION_LINEAL", "RANDOM_FOREST"]
VENTANA = 4
RETARDOS = (1, 2, 4)


# --------------------------------------------------------------------------- #
# Pronosticadores: reciben la historia (np.ndarray) y devuelven h valores.
# --------------------------------------------------------------------------- #

def _ingenuo(y: np.ndarray, h: int) -> np.ndarray:
    return np.repeat(y[-1], h)


def _media_movil(y: np.ndarray, h: int) -> np.ndarray:
    return np.repeat(y[-VENTANA:].mean(), h)


def _suavizamiento(y: np.ndarray, h: int) -> np.ndarray:
    from statsmodels.tsa.holtwinters import ExponentialSmoothing, SimpleExpSmoothing

    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            if len(y) >= 12 and np.ptp(y) > 0:
                ajuste = ExponentialSmoothing(y, trend="add", damped_trend=True,
                                              initialization_method="estimated").fit()
            else:
                ajuste = SimpleExpSmoothing(y, initialization_method="estimated").fit()
            return np.asarray(ajuste.forecast(h), dtype=float)
        except Exception:  # serie constante o sin convergencia
            return _media_movil(y, h)


def _atributos(y: np.ndarray, t: int) -> list[float]:
    """Atributos para pronosticar la semana t con la historia y[:t]."""
    return [float(t)] + [float(y[t - r]) for r in RETARDOS] + [float(y[t - VENTANA:t].mean())]


def _recursivo(modelo_factory: Callable[[], object]) -> Callable[[np.ndarray, int], np.ndarray]:
    def pronosticar(y: np.ndarray, h: int) -> np.ndarray:
        inicio = max(RETARDOS + (VENTANA,))
        if len(y) - inicio < 6:
            return _media_movil(y, h)
        X = np.array([_atributos(y, t) for t in range(inicio, len(y))])
        objetivo = y[inicio:]
        modelo = modelo_factory()
        modelo.fit(X, objetivo)
        historia = list(y)
        salida = []
        for _ in range(h):
            arr = np.asarray(historia)
            valor = float(modelo.predict(np.array([_atributos(arr, len(arr))]))[0])
            valor = max(0.0, valor)
            salida.append(valor)
            historia.append(valor)
        return np.array(salida)

    return pronosticar


def _lineal():
    from sklearn.linear_model import Ridge

    return Ridge(alpha=1.0)


def _bosque():
    from sklearn.ensemble import RandomForestRegressor

    return RandomForestRegressor(n_estimators=120, max_depth=6, min_samples_leaf=2, random_state=42, n_jobs=1)


PRONOSTICADORES: dict[str, Callable[[np.ndarray, int], np.ndarray]] = {
    "INGENUO": _ingenuo,
    "MEDIA_MOVIL": _media_movil,
    "SUAVIZAMIENTO_EXP": _suavizamiento,
    "REGRESION_LINEAL": _recursivo(_lineal),
    "RANDOM_FOREST": _recursivo(_bosque),
}

PARAMETROS = {
    "INGENUO": {},
    "MEDIA_MOVIL": {"ventana": VENTANA},
    "SUAVIZAMIENTO_EXP": {"tendencia": "aditiva amortiguada", "min_semanas_tendencia": 12},
    "REGRESION_LINEAL": {"modelo": "Ridge", "alpha": 1.0, "retardos": list(RETARDOS), "media_movil": VENTANA},
    "RANDOM_FOREST": {"arboles": 120, "profundidad": 6, "hoja_min": 2, "retardos": list(RETARDOS),
                      "media_movil": VENTANA},
}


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
    """Error medio del pronostico ingenuo dentro de la muestra de entrenamiento."""
    if len(entrenamiento) < 2:
        return 0.0
    return float(np.mean(np.abs(np.diff(entrenamiento))))


# --------------------------------------------------------------------------- #
# Evaluacion y proyeccion
# --------------------------------------------------------------------------- #

@dataclass
class Evaluacion:
    algoritmo: str
    metricas: Metricas
    sigma_por_producto: dict[int, float]


def evaluar(series: dict[int, np.ndarray], prueba: int) -> list[Evaluacion]:
    resultados = []
    for nombre in ALGORITMOS:
        f = PRONOSTICADORES[nombre]
        reales, pronos, escalas, sigmas = [], [], [], {}
        for idp, y in series.items():
            entrenamiento, control = y[:-prueba], y[-prueba:]
            p = f(entrenamiento, prueba)
            reales.append(control)
            pronos.append(p)
            escalas.append(escala_mase(entrenamiento))
            sigmas[idp] = float(np.sqrt(np.mean((control - p) ** 2)))
        r = np.concatenate(reales)
        pr = np.concatenate(pronos)
        escala = float(np.mean([e for e in escalas if e > 0])) if any(e > 0 for e in escalas) else 0.0
        resultados.append(Evaluacion(nombre, metricas(r, pr, escala), sigmas))
    return resultados


def elegir(evaluaciones: list[Evaluacion]) -> Evaluacion:
    return min(evaluaciones, key=lambda e: (e.metricas.mase, e.metricas.rmse))


def proyectar(algoritmo: str, serie: list[PuntoSerie], horizonte: int,
              sigma: float | None = None) -> list[PuntoProyectado]:
    ordenada = sorted(serie, key=lambda p: p.semana_inicio)
    y = np.array([p.cantidad_vendida for p in ordenada], dtype=float)
    valores = PRONOSTICADORES[algoritmo](y, horizonte)
    if sigma is None:
        # Sin evaluacion: desviacion de los errores del ingenuo de un paso.
        sigma = float(np.sqrt(np.mean(np.diff(y) ** 2))) if len(y) > 1 else 0.0
    ultimo = ordenada[-1].semana_inicio
    salida = []
    for h in range(1, horizonte + 1):
        inicio = ultimo + timedelta(weeks=h)
        centro = max(0.0, float(valores[h - 1]))
        margen = 1.96 * sigma * math.sqrt(h)
        salida.append(PuntoProyectado(
            periodo_inicio=inicio,
            periodo_fin=inicio + timedelta(days=6),
            cantidad_proyectada=round(centro, 2),
            limite_inferior=round(max(0.0, centro - margen), 2),
            limite_superior=round(centro + margen, 2),
        ))
    return salida


def pronostico_ingenuo(serie: list[PuntoSerie], horizonte: int) -> list[PuntoProyectado]:
    """Compatibilidad: pronostico ingenuo de referencia."""
    return proyectar("INGENUO", serie, horizonte)
