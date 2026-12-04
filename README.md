# Sistema web de gestión comercial y operativa — Distribuidora Triguero

Sistema web para optimizar la gestión comercial y operativa mediante proyecciones de ventas y variaciones cambiarias del dólar.

## Arquitectura

| Componente | Carpeta | Tecnología |
|---|---|---|
| Frontend (SPA) | `frontend/` | JavaScript ES2022, Vite, Chart.js |
| Backend (API REST `/api/v1`) | `backend/` | Java 17, Spring Boot 3, Spring Security (JWT), Spring Data JPA, Maven |
| Base de datos | `database/` | PostgreSQL 15+ (esquema `triguero`) |
| Servicio de predicción | `prediccion/` | Python 3.11, FastAPI, pandas, statsmodels, scikit-learn |

## Base de datos (Anexo D)

`database/01_esquema.sql` crea el esquema `triguero` con:

- 31 tablas: `rol`, `usuario`, `categoria`, `unidad_medida`, `producto`, `proveedor`, `cliente`, `tipo_cambio`, `compra`, `detalle_compra`, `cotizacion`, `detalle_cotizacion`, `venta`, `detalle_venta`, `despacho`, `movimiento_inventario`, `cuenta_cobrar`, `pago_cliente`, `cuenta_pagar`, `pago_proveedor`, `historial_precio`, `modelo_prediccion`, `proyeccion_venta`, `bitacora`, `empresa_prefabricado`, `serie_vigueta`, `cotizacion_vigueta`, `detalle_cotizacion_vigueta`, `tarifa_transporte`, `pedido`, `pago_pedido`.
- Funciones del Kardex `fn_registrar_entrada` y `fn_registrar_salida` (costo promedio ponderado, bloqueo de fila, validación de stock).
- Vista `v_ventas_semanales` (ventas por producto y semana, sin anuladas, semanas vacías en cero).

```bash
psql -U postgres -c "CREATE DATABASE triguero_db ENCODING 'UTF8'"
psql -U postgres -d triguero_db -f database/01_esquema.sql
psql -U postgres -d triguero_db -f database/02_datos_iniciales.sql
psql -U postgres -d triguero_db -f database/03_pruebas_kardex.sql   # pruebas, no deja datos
```

`02_datos_iniciales.sql` carga roles, categorías, unidades y el usuario `admin` con una contraseña temporal que debe cambiarse en el primer ingreso.

Para desarrollo, `04_datos_demo.sql` carga datos **ilustrativos** (productos con rendimiento, stock inicial por Kardex, clientes, tipo de cambio y los usuarios de prueba `vendedor`, `asesor` y `almacen`, y tarifas de transporte externo; las contraseñas temporales están en el propio script). No debe ejecutarse en producción.

```bash
psql -U postgres -d triguero_db -f database/04_datos_demo.sql
```

Si la base se creó con una versión anterior (24 tablas), `05_migracion_viguetas.sql` agrega las tablas de viguetas y carga el catálogo de precios (`catalogo_viguetas.sql`, tomado de la hoja PRECIOS de `PAGOS_VIGUETAS.xlsx`):

```bash
psql -U postgres -d triguero_db -f database/05_migracion_viguetas.sql
psql -U postgres -d triguero_db -f database/06_migracion_transporte.sql   # transporte en la cotizacion general
psql -U postgres -d triguero_db -f database/07_migracion_pedidos_roles.sql   # rol ASESOR, transporte externo, pedidos y pagos
psql -U postgres -d triguero_db -f database/08_migracion_sobopret.sql        # series SOBOPRET y complementos
psql -U postgres -d triguero_db -f database/09_migracion_despachos.sql       # despachos de pedidos validados
psql -U postgres -d triguero_db -f database/10_migracion_ventas.sql          # numeracion de ventas y compras
```

## Roles (RBAC)

| Rol | Alcance |
|---|---|
| Administrador | Acceso total: configuración, precios (promedio ponderado), tarifas, usuarios y reportes. Puede fijar un transporte externo menor a Bs 800. |
| Asesor comercial | Punto de venta, cuentas por cobrar, validación de pedidos, adelantos y pagos, reportes y proyecciones (sin utilidad ni compras). |
| Vendedor | Solo cotizaciones (propias) y solicitudes de pedido. Sin historial de ventas ni cobros. Viguetas con +5 % sobre el precio regular. |
| Almacén | Compras y su recepción, despachos (salida y entrega) y Kardex. |

## Reglas comerciales

- Las cotizaciones valen **24 horas**; luego quedan vencidas. Una cotización pendiente o vencida puede **modificarse** (conserva su número) y sus precios se actualizan a `max(costo promedio, costo de reposición) × (1 + margen)`.
- Transporte **interno** por km (`km × 2 × (combustible ÷ km por litro + mantenimiento)`) o monto, y **externo** por tarifa fija de destino (mínimo Bs 800).
- PDF de viguetas sin metros lineales ni precio por metro: total por línea y **cantidad total de aceros** (cantidad × aceros de la serie).
- Pedidos: se solicitan desde una cotización vigente con cliente; los adelantos y pagos actualizan el saldo en la misma transacción.
- **Cliente frecuente:** al validarse su 5.º pedido (más de 4 compras), un cliente eventual pasa a **fijo** automáticamente (queda en la bitácora). El crédito solo se habilita a clientes fijos, con plazo de 0 a 3 días (RN-10) y límite de crédito.
- **Despachos:** solo de pedidos validados, uno activo por pedido. Estados `PROGRAMADO → EN_RUTA → ENTREGADO` (o `CANCELADO`, que devuelve el pedido a la lista por programar). Un despacho programado con fecha pasada se marca como atrasado.
- **Ventas:** la venta es la que **descuenta el stock** (salida `VENTA` del Kardex) y guarda el costo promedio de cada línea para la utilidad (RN-09); el despacho solo respalda la entrega y, al entregarse, la venta del pedido pasa a `DESPACHADA`. Venta directa (precio vigente), desde un pedido validado (lo adelantado se considera pagado; el saldo va a crédito) o desde una cotización vigente sin pedido. Crédito solo a clientes fijos habilitados, dentro del límite y sin cuentas vencidas. Las ventas no se borran: el administrador las **anula** (RN-16), el stock vuelve como `DEVOLUCION_CLIENTE` y se quita la cuenta por cobrar si no tiene abonos.
- **Compras:** en dólares se aplica el tipo de cambio oficial vigente a la fecha y queda congelado (RN-04, RN-05); el transporte y otros costos se prorratean por valor en el costo unitario. Al **recibir** se registra la entrada `COMPRA` (recalcula el costo promedio), se actualiza el costo de reposición y queda el historial de costos. A crédito genera la cuenta por pagar; anular una compra recibida la devuelve al proveedor (`DEVOLUCION_PROVEEDOR`).
- **Cuentas por cobrar y por pagar:** `PENDIENTE → PARCIAL → PAGADA`; pasan a `VENCIDA` si llega la fecha con saldo. Cada abono bloquea la cuenta y no puede superar el saldo.
- **Proyecciones:** el servicio de predicción compara 5 algoritmos (ingenuo, media móvil, Holt, regresión lineal y Random Forest) reservando las últimas 8 semanas; elige el de menor MASE, lo deja como único modelo activo (RN-17) y proyecta 4 semanas con intervalo del 95 % (RN-18). Requiere 26 semanas de historial por producto.
- **Tipo de cambio:** un valor oficial por día. Se lee del portal del BCB (botón o tarea automática a las 08:30, 12:30 y 16:30, hora de Bolivia); si la lectura falla o ya existe un valor manual, se conserva el registro manual.

## Módulos implementados

| Módulo | Backend | Frontend |
|---|---|---|
| Autenticación (JWT, BCrypt, roles) | `POST /api/v1/auth/login` | Inicio de sesión |
| Panel principal | `GET /api/v1/panel/resumen` | Indicadores, ventas 7 días, alertas de stock, demanda proyectada |
| Cotizaciones (CU09, RN-12, RN-13) | `GET/POST /api/v1/cotizaciones`, `GET /{id}`, `PATCH /{id}/estado`, `GET /{id}/pdf` | Cotizador por m², ml o unidad; historial; PDF |
| Cotización de viguetas | `POST /api/v1/cotizaciones/viguetas` (y `/calcular`), `GET /cotizaciones/viguetas/{id}`, `GET/PUT /api/v1/viguetas/...` (precios: solo administrador) | Viguetas, plastoformo y casetones; transporte por km o manual; prorrateo del precio final; editor de precios |
| Pedidos, adelantos y pagos | `GET/POST /api/v1/pedidos`, `PATCH /{id}/validar`, `PATCH /{id}/anular`, `POST /{id}/pagos` | Pedidos y cobros (vendedor: Mis pedidos) |
| Usuarios, precios y tarifas | `GET/POST/PATCH /api/v1/usuarios`, `GET /api/v1/precios/sugeridos`, `POST /api/v1/precios/aprobar`, `GET/POST/PUT /api/v1/tarifas-transporte` | Usuarios y roles; Costos y precios |
| Tipo de cambio | `GET/POST /api/v1/tipos-cambio`, `POST /api/v1/tipos-cambio/bcb` | Historial con variación, gráfico y registro (administrador; el asesor consulta) |
| Clientes y proveedores | `GET /api/v1/clientes/gestion`, `GET/PUT /api/v1/clientes/{id}`, `POST /api/v1/clientes/registro`, `GET/POST/PUT /api/v1/proveedores` | Pestañas de clientes (crédito, compras, saldo, frecuente) y proveedores |
| Productos | `GET /api/v1/productos/gestion`, `POST /api/v1/productos`, `PUT /api/v1/productos/{id}`, `GET /api/v1/categorias`, `GET /api/v1/unidades` | Catálogo con margen, precio sugerido, stock mínimo, rendimiento e inventario inicial |
| Kardex | `GET /api/v1/productos/{id}/kardex?desde&hasta` | Movimientos por rango con saldo inicial y final valorados (CPP); exportación CSV |
| Despachos | `GET/POST /api/v1/despachos`, `GET /despachos/por-despachar`, `PUT /{id}`, `PATCH /{id}/estado` | Programación, salida a ruta y entrega; el panel muestra despachos pendientes y deudas |
| Punto de venta | `GET/POST /api/v1/ventas`, `GET /ventas/convertibles`, `POST /ventas/desde-pedido/{id}`, `POST /ventas/desde-cotizacion/{id}`, `GET /ventas/{id}`, `GET /ventas/{id}/pdf`, `PATCH /ventas/{id}/anular` | Venta directa, de pedidos y cotizaciones; historial con utilidad (administrador); nota de venta en PDF |
| Compras y cuentas por pagar | `GET/POST /api/v1/compras`, `GET /compras/tipo-cambio`, `PATCH /compras/{id}/recibir`, `PATCH /compras/{id}/anular`, `GET /api/v1/cuentas-pagar`, `POST /cuentas-pagar/{id}/pagos` | Registro en Bs o USD con prorrateo, recepción y pagos a proveedores |
| Cuentas por cobrar | `GET /api/v1/cuentas-cobrar`, `GET /cuentas-cobrar/{id}`, `POST /cuentas-cobrar/{id}/pagos` | Saldos, vencidas, principales deudores y cobros |
| Reportes | `GET /api/v1/reportes?desde&hasta` | Ventas por día, productos, categorías, canales, pagos, usuarios, clientes, compras, inventario valorado y cartera; CSV |
| Proyecciones | `GET /api/v1/proyecciones`, `GET /proyecciones/productos/{id}`, `POST /proyecciones/generar` (administrador) | Comparación de modelos, gráfico con intervalo y demanda frente al stock |
| Catálogo (consulta) | `GET /api/v1/productos`, `GET/POST /api/v1/clientes`, `GET /api/v1/tipos-cambio/vigente` | Buscadores del cotizador |

## Ejecución en desarrollo

**Backend** (puerto 8080)

```bash
cd backend
set DB_PASSWORD=...        # PowerShell: $env:DB_PASSWORD="..."
mvn spring-boot:run
# GET http://localhost:8080/api/v1/health
```

Variables: `DB_URL`, `DB_USER`, `DB_PASSWORD`, `JWT_SECRET`, `CORS_ORIGINS`, `PREDICCION_URL`.

**Frontend** (puerto 5173)

```bash
cd frontend
npm install
npm run dev
```

**Servicio de predicción** (puerto 8000)

```bash
cd prediccion
py -3.11 -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
pytest
```

## Demostración de proyecciones (datos piloto)

Las proyecciones necesitan al menos 26 semanas de ventas por producto. Para demostrarlas sin ensuciar la base real, se usa una **copia** con 52 semanas de ventas ficticias (`database/datos_piloto.sql`; el script se niega a correr en `triguero_db`):

```powershell
$env:PGPASSWORD="..."
psql -h 127.0.0.1 -U postgres -c "DROP DATABASE IF EXISTS triguero_demo"
psql -h 127.0.0.1 -U postgres -c "CREATE DATABASE triguero_demo ENCODING 'UTF8'"
pg_dump -h 127.0.0.1 -U postgres triguero_db | psql -h 127.0.0.1 -U postgres -q -d triguero_demo
psql -h 127.0.0.1 -U postgres -d triguero_demo -f database/datos_piloto.sql
```

Luego se inicia el servicio de predicción y el backend apuntando a la copia (`$env:DB_URL="jdbc:postgresql://127.0.0.1:5432/triguero_demo"`), y en **Proyecciones** el administrador presiona «Entrenar y proyectar». Las ventas piloto se numeran `PIL-…` y no mueven el Kardex.

## Pruebas

- Backend: `mvn test` (JUnit 5, Mockito)
- Predicción: `pytest`
- Base de datos: `database/03_pruebas_kardex.sql`
