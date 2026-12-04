# Informe de auditoría de seguridad y coherencia de datos

**Sistema:** Sistema web Distribuidora Triguero (Spring Boot 3.5 + Vite + PostgreSQL 16)
**Fecha:** 04/12/2026
**Método:**
- Pruebas automatizadas (61 casos) contra una copia de la base (`triguero_auditoria`), sin tocar los datos reales.
- Revisión del código del backend y del frontend.
- Consulta de solo lectura a la base real.

## 1. Resultado general

| | Antes | Después |
|---|---|---|
| Pruebas ejecutadas | 61 | 61 |
| Fallas | 12 (11 reales, 1 falso positivo) | **0** |

Áreas probadas:
1. Autenticación.
2. Autorización por roles.
3. Entradas (inyección SQL, XSS, tamaños).
4. Valores incoherentes (reglas matemáticas).
5. Cabeceras y configuración.

## 2. Hallazgos y correcciones

| # | Hallazgo | Severidad | Corrección |
|---|---|---|---|
| 1 | **Clave JWT de ejemplo en `application.yml`.** Quien leyera el repositorio podía fabricar un token de administrador. | Crítica | `JwtService`: si `JWT_SECRET` no está definido o es la clave de ejemplo, se genera una clave aleatoria de 64 bytes en cada arranque. Si está definido, se exigen como mínimo 32 bytes. |
| 2 | **Un usuario desactivado seguía usando su token** hasta 8 h. Un cambio de rol tampoco se aplicaba. | Alta | `JwtAuthFilter`: en cada solicitud se verifica en la base que el usuario siga activo y se usa su rol vigente. |
| 3 | **Sin límite de intentos de inicio de sesión** (fuerza bruta). | Alta | `LimiteIntentos`: 5 fallos por usuario en 15 minutos devuelven 429. No se limita por IP, porque detrás del proxy todos comparten la misma IP. |
| 4 | **El Kardex exponía costo promedio y valor del inventario al rol VENDEDOR.** | Media | Restringido a ADMINISTRADOR, ASESOR y ALMACÉN, en el backend (`@PreAuthorize`) y en el menú (`router.js`). |
| 5 | **Cantidades fraccionarias en productos por unidad** (0,5 bolsas de cemento). | Media | Nueva columna `unidad_medida.fraccionable`. `ReglasCantidad` exige número entero para bolsa, barra y pieza, y hasta 2 decimales para kg y m. Aplica en cotización, venta y compra. |
| 6 | **Cantidades y precios absurdos** (10¹², 10²⁰) aceptados en compras y ventas. | Media | Tope de 999 999 unidades por línea y de Bs 9 999 999 por precio, flete u otros gastos. Como máximo 4 decimales en el precio. |
| 7 | **Viguetas y plastoformo:** se aceptaban 2,5 viguetas, medida de 500 m y bloques de 99 m. | Media | Cantidad entera, vigueta de 12 m como máximo, bloque de 6 m por lado como máximo. |
| 8 | **Tipo de cambio absurdo** (Bs 900 por USD). | Media | Rango de 1 a 100 con 4 decimales como máximo, en la API y con CHECK en la base. La regla `compra ≤ venta` también va en la base. |
| 9 | **Precio de venta menor al costo promedio** (venta a pérdida). | Media | `ProductoService` rechaza el precio si está por debajo del costo, al crear o al editar un producto. |
| 10 | **Inyección de fórmulas en el CSV del Kardex y de los reportes.** Un texto como `=HYPERLINK(...)` se ejecutaba al abrirlo en Excel. | Baja | `textoSeguroCsv()` antepone `'` a los textos que empiezan con `= + - @`. Los números negativos no se modifican. |

### Controles que ya estaban bien (sin cambios)

- **Tokens alterados:** un token con `alg=none` o con el rol editado se rechaza.
- **Inicio de sesión:** el mensaje es genérico y no revela si el usuario existe.
- **Roles:** cada rol recibe 403 en los módulos que no le corresponden.
- **Acceso a datos ajenos:** un vendedor no puede ver la cotización ni el pedido de otro (IDOR).
- **Costos:** no se exponen al vendedor en `/productos`.
- **Inyección SQL:** sin efecto, porque se usan consultas parametrizadas.
- **XSS:** el frontend escapa los textos con `escapar()` y `textContent`.
- **Paginación:** limitada a 100 registros.
- **Tamaños de texto:** un nombre de 5 000 caracteres devuelve 400.
- **Validaciones de negocio:**
  - Pagos mayores al saldo, métodos de pago inventados, montos con 3 decimales.
  - Fechas futuras.
  - Vencimiento de crédito anterior a la compra.
  - Descuentos negativos o mayores al 100 %.
- **Cabeceras:** `X-Content-Type-Options: nosniff` y `X-Frame-Options: DENY`.
- **CORS:** rechaza orígenes ajenos.
- **Actuator:** no está expuesto.

## 3. Revisión de los datos reales (solo lectura)

- **Tipos de cambio:** entre 12,01 y 12,08, sin casos de compra mayor que venta.
- **Bolsa, barra y pieza:** no hay cantidades fraccionarias.
- **Precios:** ningún producto tiene un precio de venta menor a su costo promedio.

Las nuevas reglas no chocan con ningún dato existente.

## 4. Pasos para aplicar en la base real

1. Ejecutar `database/11_migracion_auditoria.sql` sobre `triguero_db`. Agrega `fraccionable` y los CHECK del tipo de cambio.
2. Reiniciar el backend. Con `ddl-auto: validate` no arranca sin la nueva columna.
3. Desde ahora, cada reinicio sin `JWT_SECRET` invalida las sesiones abiertas. En producción hay que definir `JWT_SECRET`.

## 5. Recomendaciones para producción

1. **Definir `JWT_SECRET`** (32 bytes aleatorios o más) y **`CORS_ORIGINS`** con el dominio real.
2. **Usar solo HTTPS** (proxy inverso con certificado).
3. **Cambiar todas las contraseñas de desarrollo**, de PostgreSQL y de los 4 usuarios del sistema.
4. **Bloqueo de cuentas:** un atacante puede bloquear una cuenta a propósito durante 15 minutos (5 intentos fallidos). Es el costo aceptado de frenar la fuerza bruta. Si molesta, se puede añadir un CAPTCHA en lugar del bloqueo.
5. **Búsquedas (riesgo bajo):** los comodines `%` y `_` de LIKE no se escapan. Una búsqueda con `%` devuelve más resultados, sin riesgo de inyección.
6. **Contador de intentos:** vive en memoria y se reinicia con el servidor. Con varios servidores habría que llevarlo a la base o a Redis.
