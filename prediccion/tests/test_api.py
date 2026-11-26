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


def test_proyeccion_ingenua_repite_ultima_semana():
    serie = _serie(30)
    r = cliente.post("/proyecciones", json={"id_producto": 1, "horizonte": 3, "serie": serie})
    assert r.status_code == 200
    datos = r.json()
    assert datos["algoritmo"] == "INGENUO"
    assert len(datos["proyecciones"]) == 3
    ultima = serie[-1]["cantidad_vendida"]
    for p in datos["proyecciones"]:
        assert p["cantidad_proyectada"] == ultima
        assert p["limite_inferior"] <= p["cantidad_proyectada"] <= p["limite_superior"]


def test_historial_insuficiente():
    r = cliente.post("/proyecciones", json={"id_producto": 1, "serie": _serie(10)})
    assert r.status_code == 422
