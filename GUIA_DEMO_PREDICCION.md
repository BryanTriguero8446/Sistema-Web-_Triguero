# Guía del sistema predictivo: regresión lineal

## 1. Qué hace, en una frase

Con las ventas de cada producto **semana a semana**, el sistema ajusta una **regresión lineal** y estima cuánto se venderá en las próximas 4 semanas. Junto con cada estimación da un **rango probable al 95 %**. Así el negocio decide qué comprar y cuánto.

## 2. Recorrido de los datos (arquitectura)

```
Ventas registradas  ──►  Vista v_ventas_semanales  ──►  Backend Spring Boot
 (tabla venta /           (suma por producto y          (envía las series
  detalle_venta)           semana, semanas sin           al servicio Python)
                           venta = 0)                          │
                                                               ▼
Pantalla "Proyecciones" ◄── Tablas modelo_prediccion ◄── Servicio Python (FastAPI)
 (KPIs, gráfico, tabla)      y proyeccion_venta           regresión lineal +
                                                          métricas + intervalo
```

1. El administrador pulsa **"Entrenar y proyectar"**.
2. El backend lee la vista `v_ventas_semanales`. Usa solo semanas completas, nunca la semana en curso.
3. El backend envía las series al microservicio Python (`POST /modelos/entrenar`, puerto 8000).
4. Python ajusta el modelo, mide su error y devuelve las proyecciones.
5. El backend guarda el modelo como **único activo** (RN-17) y las proyecciones con su intervalo (RN-18).
6. La pantalla muestra el resultado.

Los productos con **menos de 26 semanas** de historial se omiten, porque no hay datos suficientes para que el modelo aprenda.

## 3. El modelo: qué variables usa

Para cada producto se ajusta esta ecuación:

```
venta estimada = b0 + b1·x1 + b2·x2 + b3·x3 + b4·x4 + b5·x5
```

| Variable | Qué es | Qué aporta |
|---|---|---|
| x1 | Número de semana (1, 2, 3, …) | **Tendencia**: si el producto se vende cada vez más o menos |
| x2 | Venta de la semana anterior | Lo más reciente, normalmente lo que más pesa |
| x3 | Venta de hace 2 semanas | Confirma si un cambio se mantiene |
| x4 | Venta de hace 4 semanas | **Ciclo mensual**, por ejemplo compras a fin de mes |
| x5 | Promedio de las últimas 4 semanas | **Nivel** actual de la demanda, suaviza picos |

- Los coeficientes **b0…b5** se calculan por **mínimos cuadrados**: son los números que hacen **mínima la suma de los errores al cuadrado** entre lo que el modelo estima y lo que realmente se vendió en el historial.
- Lo hace la biblioteca `scikit-learn` (`LinearRegression`).
- **Cada producto tiene sus propios coeficientes**, porque el cemento no se comporta igual que las carretillas.
- Código: `prediccion/app/modelos.py`, funciones `atributos()`, `ajustar()` y `pronosticar()`.

### Cómo aprende (tabla de entrenamiento)

Con 52 semanas de historial, cada semana a partir de la 5ª se convierte en un ejemplo. Las 4 primeras no tienen semanas anteriores suficientes.

| semana (x1) | t-1 (x2) | t-2 (x3) | t-4 (x4) | prom. 4 (x5) | **venta real (y)** |
|---|---|---|---|---|---|
| 5 | venta sem. 4 | venta sem. 3 | venta sem. 1 | prom. sem. 1-4 | venta sem. 5 |
| 6 | venta sem. 5 | venta sem. 4 | venta sem. 2 | prom. sem. 2-5 | venta sem. 6 |
| … | … | … | … | … | … |
| 52 | venta sem. 51 | venta sem. 50 | venta sem. 48 | prom. sem. 48-51 | venta sem. 52 |

La regresión busca los b0…b5 que mejor reproducen la columna **y** a partir de las demás.

## 4. Ejemplo real: Cemento IP-30 (datos de la demo)

**Ventas de las últimas semanas:** 61,92 · 67,86 · 78,48 · 77,11 bolsas (la última es la semana 52).

**Coeficientes que encontró el modelo:**

| b0 | b1 (semana) | b2 (t-1) | b3 (t-2) | b4 (t-4) | b5 (prom. 4) |
|---|---|---|---|---|---|
| 7,431 | 0,0886 | 0,7272 | 0,3988 | −0,4211 | 0,1259 |

**Cálculo para la semana 53:**

```
x1 = 52         x2 = 77,11      x3 = 78,48      x4 = 61,92
x5 = (61,92 + 67,86 + 78,48 + 77,11) / 4 = 71,34

venta = 7,431 + 0,0886·52 + 0,7272·77,11 + 0,3988·78,48 − 0,4211·61,92 + 0,1259·71,34
      = 7,43  +   4,61    +    56,08     +    31,30     −    26,08     +    8,98
      ≈ 82,3 bolsas
```

**Cómo se leen los coeficientes:**
- **b2 = 0,73:** por cada bolsa vendida la semana pasada, se esperan unas 0,73 en la siguiente. La venta reciente es la que más pesa.
- **b1 = 0,09:** la tendencia suma unas 0,09 bolsas cada semana. Es un crecimiento leve.
- **b4 negativo:** si hace un mes hubo un pico, el modelo espera un poco menos ahora. Es un ciclo que se compensa.

**Semanas siguientes (recursivo).** Para la semana 54 el modelo no conoce la venta real de la 53. Usa su propia estimación (82,3) como "venta de la semana anterior" y repite el cálculo. Así resultan 82,3 → 83,8 → 83,0 → 83,9 para las próximas 4 semanas.

Nota: la pantalla muestra como "próxima semana" la siguiente a la semana en curso. En este ejemplo es 83,8, porque la semana en curso todavía no terminó y no entra al entrenamiento.

## 5. Cómo se mide si el modelo es bueno (validación holdout)

No se puede medir el error con datos que el modelo ya vio, porque sería como dar un examen con las respuestas. Por eso:

1. Se **ocultan las últimas 8 semanas** de cada producto.
2. El modelo se entrena solo con las semanas anteriores (44 de 52).
3. Pronostica esas 8 semanas ocultas.
4. Se compara lo pronosticado con lo que realmente se vendió.
5. Después se **vuelve a entrenar con las 52 semanas** para proyectar el futuro.

**Métricas que muestra la pantalla** (todos los productos juntos, datos demo):

| Métrica | Valor | Significado |
|---|---|---|
| **MAE** (error absoluto medio) | 6,19 | En promedio el modelo se equivoca en unas **6 unidades por semana** |
| **RMSE** (raíz del error cuadrático medio) | 8,12 | Como el MAE, pero castiga más los errores grandes. Si es parecido al MAE, no hay errores extremos |
| **R²** (coeficiente de determinación) | 0,904 | El modelo explica el **90 %** de la variación de las ventas. 1 sería perfecto y 0 sería no explicar nada |

Fórmulas, con *real* = venta real, *est* = venta estimada y *n* = cantidad de semanas de prueba:

```
MAE  = promedio( |real − est| )
RMSE = raíz( promedio( (real − est)² ) )
R²   = 1 − Σ(real − est)² / Σ(real − promedio_real)²
```

## 6. El intervalo de confianza del 95 %

Una estimación nunca es exacta, así que cada proyección trae un **rango**:

```
límite = estimación ± 1,96 × σ × √h
```

- **σ (sigma)** es el error típico (RMSE) **de ese producto** en las 8 semanas de prueba. Para el Cemento IP-30, σ = 8,23 bolsas.
- **1,96** es el valor de la distribución normal que deja el 95 % de los casos dentro del rango.
- **√h** ensancha el rango cuanto más lejos se proyecta (h = 1, 2, 3, 4 semanas). Por eso en el gráfico la franja se abre como un abanico.
- **El límite inferior nunca baja de 0**, porque no existen ventas negativas.

Ejemplo, Cemento IP-30, semana 2 (h = 2):

```
83,78 ± 1,96 × 8,23 × √2 = 83,78 ± 22,8  →  entre 61 y 107 bolsas
```

Lectura para el negocio: "la próxima semana se venderán unas 84 bolsas; con 95 % de confianza, entre 61 y 107".

## 7. Qué muestra la pantalla "Proyecciones"

1. **Tarjetas de indicadores:**
   - Modelo activo con su versión y fecha (por ejemplo `v20261204-141258`).
   - MAE con RMSE.
   - R².
   - Semanas de prueba.
2. **"Cómo calcula el modelo":** la ecuación y las 5 variables. Sirve para explicarlo en la defensa.
3. **Gráfico:**
   - Línea negra: las 52 semanas vendidas.
   - Puntos naranjas: las 4 semanas proyectadas.
   - Franja: el intervalo del 95 %.
   - Se cambia de producto con el selector.
4. **Tabla "Demanda de la próxima semana":**
   - Promedio de las últimas 4 semanas.
   - Proyección con su intervalo.
   - Stock actual y **cobertura**, es decir, cuántas semanas alcanza el stock.
5. **Exportar CSV:** para Excel.

## 8. Encender la demo

La base real todavía no tiene ventas, así que la demo usa **`triguero_demo`**: una copia de la base real con 52 semanas de ventas **simuladas** (`database/datos_piloto.sql`). Ese script se niega a ejecutarse sobre la base real.

Abre tres terminales de PowerShell en la carpeta `Sistema web`.

**Terminal 1: servicio de predicción (puerto 8000)**
```powershell
cd prediccion; .\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
```

**Terminal 2: backend con la base demo (puerto 8081)**
```powershell
cd backend; $env:DB_PASSWORD='8446'; $env:DB_URL='jdbc:postgresql://127.0.0.1:5432/triguero_demo'; $env:SERVER_PORT='8081'; $env:PREDICCION_URL='http://127.0.0.1:8000'; mvn -o spring-boot:run
```

**Terminal 3: frontend de la demo (puerto 5176)**
```powershell
$env:VITE_BACKEND_URL='http://127.0.0.1:8081'; npm --prefix frontend run dev -- --port 5176
```

Después:
1. Abre **http://localhost:5176** e inicia sesión con `admin`.
2. Ve a **Análisis → Proyecciones**.
3. Pulsa **Entrenar y proyectar** (unos 10 segundos).

Extra para el ingeniero: **http://localhost:8000/docs** muestra la API del servicio Python (documentación automática de FastAPI).

**Recrear la base demo**, si hace falta:
```powershell
$env:PGPASSWORD='8446'; psql -h 127.0.0.1 -U postgres -c "DROP DATABASE IF EXISTS triguero_demo WITH (FORCE)"; psql -h 127.0.0.1 -U postgres -c "CREATE DATABASE triguero_demo ENCODING 'UTF8'"
```
```powershell
$env:PGPASSWORD='8446'; pg_dump -h 127.0.0.1 -U postgres triguero_db | psql -h 127.0.0.1 -U postgres -q -d triguero_demo; psql -h 127.0.0.1 -U postgres -d triguero_demo -f database/datos_piloto.sql
```

## 9. Guion para presentarlo (5 minutos)

1. **Problema:** la distribuidora compra "a ojo". Proyectar la demanda evita quedarse sin stock o comprar de más.
2. **Arquitectura:** sección 2. Python aparte porque tiene las bibliotecas de ciencia de datos. Si se cae, el sistema sigue funcionando y la pantalla lo avisa.
3. **Pulsa "Entrenar y proyectar"** en vivo.
4. **Explica el modelo** con la tarjeta "Cómo calcula el modelo" y el ejemplo del cemento (sección 4).
5. **Explica la validación** (sección 5): "oculté 8 semanas, el modelo las pronosticó, se equivocó en unas 6 unidades y explica el 90 % de la variación".
6. **Muestra el gráfico y la tabla:** el abanico de confianza y la cobertura del stock.

## 10. Preguntas probables del ingeniero

**¿Por qué regresión lineal?**
- Es **interpretable**: cada coeficiente se puede explicar, como en la sección 4.
- Es rápida y funciona bien con pocos datos (26 a 52 semanas).
- Con estos datos logra R² = 0,90.

**¿Una regresión lineal puede tener "retardos"?**
- Sí. Es una regresión lineal **autorregresiva**: las ventas pasadas son variables de entrada.
- Sigue siendo lineal, porque la estimación es una suma de variables multiplicadas por coeficientes.

**¿Por qué 26 semanas como mínimo?**
- Las 4 primeras semanas no generan ejemplos y se reservan 8 para la prueba.
- Con 26 semanas quedan 14 ejemplos para estimar 6 coeficientes. Menos que eso no es confiable.

**¿Por qué salen decimales en bolsas?**
- Es una **estimación del promedio esperado**, no una venta.
- Al comprar se redondea hacia arriba.

**¿Los datos son reales?**
- No, son **simulados**, porque la empresa recién empieza a registrar ventas en el sistema.
- Con 26 semanas de ventas reales, el mismo botón entrena con datos reales, sin cambiar código.

**¿Qué pasa si una semana no hubo ventas?**
- La vista `v_ventas_semanales` la registra con **0**, para que la serie no tenga huecos.
- Las ventas anuladas no se cuentan.
