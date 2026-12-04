from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.main import app

cliente = TestClient(app)


def _serie(n: int) -> list[dict]:
    inicio = date(2026, 1, 5)  # lunes
    return [
        {"semana_inicio": str(inicio + timedelta(weeks=i)), "cantidad_vendida": 100 + (i % 3) * 10}
        for i in range(n)
    ]


def test_salud():
    r = cliente.get("/salud")
    assert r.status_code == 200
    assert r.json()["estado"] == "OK"


def test_proyeccion_regresion_lineal():
    serie = _serie_estacional(30, 50, 1.0)
    r = cliente.post("/proyecciones", json={"id_producto": 1, "horizonte": 3, "serie": serie})
    assert r.status_code == 200
    datos = r.json()
    assert datos["algoritmo"] == "REGRESION_LINEAL"
    assert len(datos["proyecciones"]) == 3
    for p in datos["proyecciones"]:
        assert 0 <= p["limite_inferior"] <= p["cantidad_proyectada"] <= p["limite_superior"]


def test_tendencia_perfecta_se_continua():
    """Si las ventas suben exactamente 2 por semana, la regresion debe seguir la recta."""
    inicio = date(2025, 6, 2)
    serie = [{"semana_inicio": str(inicio + timedelta(weeks=i)), "cantidad_vendida": 20 + 2 * i} for i in range(30)]
    r = cliente.post("/proyecciones", json={"id_producto": 1, "horizonte": 2, "serie": serie})
    assert r.status_code == 200
    p = r.json()["proyecciones"]
    assert abs(p[0]["cantidad_proyectada"] - (20 + 2 * 30)) < 0.5
    assert abs(p[1]["cantidad_proyectada"] - (20 + 2 * 31)) < 0.5


def test_historial_insuficiente():
    r = cliente.post("/proyecciones", json={"id_producto": 1, "serie": _serie(10)})
    assert r.status_code == 422


def _serie_estacional(n: int, base: float, tendencia: float) -> list[dict]:
    import math

    inicio = date(2025, 6, 2)
    return [
        {
            "semana_inicio": str(inicio + timedelta(weeks=i)),
            "cantidad_vendida": round(max(0.0, base + tendencia * i + 15 * math.sin(i / 2.5) + (i * 7 % 5)), 2),
        }
        for i in range(n)
    ]


def test_entrenar_regresion_lineal_y_proyecta():
    series = [
        {"id_producto": 1, "serie": _serie_estacional(52, 80, 0.8)},
        {"id_producto": 2, "serie": _serie_estacional(40, 30, 0.2)},
        {"id_producto": 3, "serie": _serie_estacional(10, 10, 0)},  # historial insuficiente
    ]
    r = cliente.post("/modelos/entrenar", json={"horizonte": 4, "semanas_prueba": 8, "series": series})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["omitidos"] == [3]
    assert d["productos_evaluados"] == 2
    assert d["algoritmo"] == "REGRESION_LINEAL"
    assert [m["algoritmo"] for m in d["metricas"]] == ["REGRESION_LINEAL"]
    assert len(d["resultados"]) == 2
    for res in d["resultados"]:
        assert len(res["proyecciones"]) == 4
        for p in res["proyecciones"]:
            assert 0 <= p["limite_inferior"] <= p["cantidad_proyectada"] <= p["limite_superior"]


def test_entrenar_sin_historial():
    r = cliente.post("/modelos/entrenar", json={"series": [{"id_producto": 1, "serie": _serie(5)}]})
    assert r.status_code == 422
