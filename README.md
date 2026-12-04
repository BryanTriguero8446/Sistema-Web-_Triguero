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
```

## Roles (RBAC)

| Rol | Alcance |
|---|---|
| Administrador | Acceso total: configuración, precios (promedio ponderado), tarifas, usuarios y reportes. Puede fijar un transporte externo menor a Bs 800. |
| Asesor comercial | Monitoreo, cartera, validación de pedidos y registro de adelantos y pagos. |
| Vendedor | Solo cotizaciones (propias) y solicitudes de pedido. Sin historial de ventas ni cobros. Viguetas con +5 % sobre el precio regular. |
| Almacén | Compras, despachos y Kardex. |

## Reglas comerciales

- Las cotizaciones valen **24 horas**; luego quedan vencidas. Una cotización pendiente o vencida puede **modificarse** (conserva su número) y sus precios se actualizan a `max(costo promedio, costo de reposición) × (1 + margen)`.
- Transporte **interno** por km (`km × 2 × (combustible ÷ km por litro + mantenimiento)`) o monto, y **externo** por tarifa fija de destino (mínimo Bs 800).
- PDF de viguetas sin metros lineales ni precio por metro: total por línea y **cantidad total de aceros** (cantidad × aceros de la serie).
- Pedidos: se solicitan desde una cotización vigente con cliente; los adelantos y pagos actualizan el saldo en la misma transacción.

## Módulos implementados

| Módulo | Backend | Frontend |
|---|---|---|
| Autenticación (JWT, BCrypt, roles) | `POST /api/v1/auth/login` | Inicio de sesión |
| Panel principal | `GET /api/v1/panel/resumen` | Indicadores, ventas 7 días, alertas de stock, demanda proyectada |
| Cotizaciones (CU09, RN-12, RN-13) | `GET/POST /api/v1/cotizaciones`, `GET /{id}`, `PATCH /{id}/estado`, `GET /{id}/pdf` | Cotizador por m², ml o unidad; historial; PDF |
| Cotización de viguetas | `POST /api/v1/cotizaciones/viguetas` (y `/calcular`), `GET /cotizaciones/viguetas/{id}`, `GET/PUT /api/v1/viguetas/...` (precios: solo administrador) | Viguetas, plastoformo y casetones; transporte por km o manual; prorrateo del precio final; editor de precios |
| Pedidos, adelantos y pagos | `GET/POST /api/v1/pedidos`, `PATCH /{id}/validar`, `PATCH /{id}/anular`, `POST /{id}/pagos` | Pedidos y cobros (vendedor: Mis pedidos) |
| Usuarios, precios y tarifas | `GET/POST/PATCH /api/v1/usuarios`, `GET /api/v1/precios/sugeridos`, `POST /api/v1/precios/aprobar`, `GET/POST/PUT /api/v1/tarifas-transporte` | Usuarios y roles; Costos y precios |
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

## Pruebas

- Backend: `mvn test` (JUnit 5, Mockito)
- Predicción: `pytest`
- Base de datos: `database/03_pruebas_kardex.sql`
