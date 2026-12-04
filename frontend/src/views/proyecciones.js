// Proyecciones de demanda semanal. El administrador entrena: el servicio de
// predicción compara cinco algoritmos con las últimas semanas reservadas y
// elige el de menor error (MASE); ese modelo queda como único activo (RN-17)
// y sus proyecciones traen intervalo de confianza del 95 % (RN-18).
import { Chart, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend, Filler } from 'chart.js';
import { api } from '../api/http.js';
import { notificar } from '../ui/notificacion.js';
import { cantidad, fechaCorta, escapar } from '../ui/formato.js';
import { kpi, fechaHora, descargarCsv } from '../ui/comun.js';

Chart.register(LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend, Filler);

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const fuente = { family: "'IBM Plex Sans', system-ui, sans-serif", size: 12 };
const NOMBRES = {
  INGENUO: 'Ingenuo (semana anterior)',
  MEDIA_MOVIL: 'Media móvil (4 semanas)',
  SUAVIZAMIENTO_EXP: 'Suavizamiento exponencial (Holt)',
  REGRESION_LINEAL: 'Regresión lineal',
  RANDOM_FOREST: 'Random Forest',
};
const num = (v, d = 2) => (v == null ? '—' : Number(v).toLocaleString('es-BO', { minimumFractionDigits: d, maximumFractionDigits: d }));
let grafico = null;
let admin = false;

export function vistaProyecciones(area, _modulo, usuario) {
  admin = usuario?.rol === 'ADMINISTRADOR';
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Proyecciones de demanda</h1>
          <p class="modulo__sub">Demanda semanal estimada por producto con el modelo activo y su intervalo de confianza del 95 %.</p>
        </div>
        ${admin ? '<button type="button" class="boton" id="py-generar">Entrenar y proyectar</button>' : ''}
      </header>
      <div id="py-cuerpo"></div>
    </section>`;
  area.querySelector('#py-generar')?.addEventListener('click', (e) => generar(area, e.currentTarget));
  cargar(area);
}

async function generar(area, boton) {
  boton.disabled = true;
  const texto = boton.textContent;
  boton.textContent = 'Entrenando modelos…';
  try {
    const r = await api.post('/proyecciones/generar', { horizonte: 4, semanasPrueba: 8 });
    notificar(`Modelo activo: ${NOMBRES[r.modelo.algoritmo] || r.modelo.algoritmo}`);
    pintar(area, r);
  } catch (e) {
    notificar(e.message, 'error', 8000);
  } finally {
    boton.disabled = false;
    boton.textContent = texto;
  }
}

async function cargar(area) {
  const cont = area.querySelector('#py-cuerpo');
  cont.innerHTML = '<div class="tarjeta es-cargando"><span class="hueso hueso--sm"></span><span class="hueso"></span></div>';
  try {
    pintar(area, await api.get('/proyecciones'));
  } catch (e) {
    cont.innerHTML = `<div class="tarjeta vacio"><p>${escapar(e.message)}</p></div>`;
  }
}

function pintar(area, r) {
  const cont = area.querySelector('#py-cuerpo');
  const m = r.modelo;
  const aviso = !r.servicioDisponible
    ? `<p class="nota-campo texto-peligro">El servicio de predicción no responde${admin ? ': inícielo (carpeta prediccion) con <span class="mono">uvicorn app.main:app --port 8000</span>' : ''}. Se muestran las últimas proyecciones guardadas.</p>`
    : '';
  if (!m) {
    cont.innerHTML = `
      <section class="tarjeta aparece">
        ${aviso}
        <div class="vacio"><p>Aún no hay un modelo entrenado. ${admin ? 'Presione «Entrenar y proyectar».' : 'El administrador debe entrenar el modelo.'}</p>
        <p class="nota-campo">Se necesitan al menos ${r.minSemanas} semanas de ventas por producto (sección 3.8.3).</p></div>
      </section>
      ${tablaHistorial(r)}`;
    return;
  }
  const con = r.productos.filter((p) => p.proximaSemana != null);
  const comparacion = [...m.comparacion].sort((a, b) => a.mase - b.mase);
  cont.innerHTML = `
    ${aviso}
    <div class="kpis aparece">
      ${kpi('Modelo activo', escapar(NOMBRES[m.algoritmo] || m.algoritmo), `${escapar(m.version)} · ${fechaHora(m.fechaEntrenamiento)}`)}
      ${kpi('Error medio (MAE)', num(m.mae), `RMSE ${num(m.rmse)} unidades`)}
      ${kpi('MASE', num(m.mase, 3), Number(m.mase) < 1 ? 'mejor que el pronóstico ingenuo' : 'error relativo al ingenuo')}
      ${kpi('R²', num(m.r2, 3), `${m.semanasPrueba} semanas de prueba`)}
    </div>
    <section class="tarjeta aparece" style="--i:1">
      <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo">Comparación de algoritmos</h2>
        <p class="tarjeta__sub">Datos: ${escapar(m.periodoDatos)} · se elige el de menor MASE${m.omitidos.length ? ` · sin historial suficiente: ${m.omitidos.map(escapar).join(', ')}` : ''}</p></div></header>
      <div class="metricas">
        ${comparacion
          .map(
            (c) => `
          <div class="metrica ${c.algoritmo === m.algoritmo ? 'es-activo' : ''}">
            <p class="metrica__nombre">${escapar(NOMBRES[c.algoritmo] || c.algoritmo)}${c.algoritmo === m.algoritmo ? ' ✓' : ''}</p>
            <p class="metrica__valor">MASE ${num(c.mase, 3)} · MAE ${num(c.mae)}<br />RMSE ${num(c.rmse)} · R² ${num(c.r2, 3)}</p>
          </div>`,
          )
          .join('')}
      </div>
    </section>
    <section class="tarjeta aparece" style="--i:2">
      <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo" id="py-titulo">Historial y proyección</h2><p class="tarjeta__sub">Últimas 52 semanas vendidas y las próximas proyectadas</p></div>
        <select class="filtros__select" id="py-producto" aria-label="Producto">${con.map((p) => `<option value="${p.idProducto}">${escapar(p.producto)}</option>`).join('')}</select></header>
      <div class="grafico grafico--alto"><canvas id="py-grafico" aria-label="Historial y proyección del producto"></canvas></div>
    </section>
    <section class="tarjeta aparece" style="--i:3">
      <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo">Demanda de la próxima semana</h2><p class="tarjeta__sub">Compare con el stock para planificar compras</p></div>
        <button type="button" class="boton boton--sec boton--sm" id="py-csv">Exportar CSV</button></header>
      <div class="tabla-env">
        <table class="tabla tabla--clic">
          <thead><tr><th scope="col">Producto</th><th scope="col" class="num">Prom. 4 sem.</th><th scope="col" class="num">Próxima semana</th><th scope="col" class="num">Intervalo 95 %</th><th scope="col" class="num">Stock</th><th scope="col">Cobertura</th></tr></thead>
          <tbody>
            ${r.productos
              .map((p) => {
                const cob = p.proximaSemana > 0 ? Number(p.stock) / Number(p.proximaSemana) : null;
                return `
              <tr ${p.proximaSemana != null ? `data-producto="${p.idProducto}" tabindex="0"` : ''}>
                <th scope="row"><strong>${escapar(p.producto)}</strong><small class="suave bloque">${escapar(p.codigo)} · ${p.semanasHistorial} semanas de historial</small></th>
                <td class="num">${cantidad(p.promedio4)}</td>
                <td class="num"><strong>${p.proximaSemana != null ? `${cantidad(p.proximaSemana)} ${escapar(p.unidad)}` : '<span class="suave">—</span>'}</strong></td>
                <td class="num suave">${p.proximaSemana != null ? `${cantidad(p.inferior)} – ${cantidad(p.superior)}` : ''}</td>
                <td class="num">${cantidad(p.stock)}</td>
                <td>${cob == null ? '<span class="suave">Sin proyección</span>' : `<span class="${cob < 1 ? 'texto-peligro' : cob < 2 ? '' : 'texto-ok'}">${cob < 1 ? 'Insuficiente' : `${num(cob, 1)} semanas`}</span><div class="barra-uso"><span style="width:${Math.min(100, (cob / 4) * 100)}%"></span></div>`}</td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </section>`;
  const sel = cont.querySelector('#py-producto');
  const ver = (id) => {
    sel.value = id;
    serie(cont, id);
  };
  sel.addEventListener('change', () => ver(sel.value));
  cont.querySelectorAll('[data-producto]').forEach((tr) => {
    tr.addEventListener('click', () => {
      ver(tr.dataset.producto);
      cont.querySelector('#py-grafico').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    tr.addEventListener('keydown', (e) => e.key === 'Enter' && ver(tr.dataset.producto));
  });
  cont.querySelector('#py-csv').addEventListener('click', () =>
    descargarCsv(
      `proyeccion-semanal_${m.version}.csv`,
      ['Código', 'Producto', 'Unidad', 'Promedio 4 semanas', 'Proyección próxima semana', 'Límite inferior', 'Límite superior', 'Stock', 'Proyección horizonte'],
      r.productos.map((p) => [p.codigo, p.producto, p.unidad, p.promedio4, p.proximaSemana, p.inferior, p.superior, p.stock, p.horizonteTotal].map((v) => (typeof v === 'number' ? String(v).replace('.', ',') : v ?? ''))),
    ),
  );
  if (con.length) serie(cont, con[0].idProducto);
}

function tablaHistorial(r) {
  return `
    <section class="tarjeta aparece" style="--i:1">
      <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo">Historial disponible</h2></div></header>
      <div class="tabla-env"><table class="tabla">
        <thead><tr><th scope="col">Producto</th><th scope="col" class="num">Semanas con datos</th><th scope="col" class="num">Prom. 4 sem.</th></tr></thead>
        <tbody>${r.productos.map((p) => `<tr><th scope="row">${escapar(p.producto)}</th><td class="num ${p.semanasHistorial < r.minSemanas ? 'texto-peligro' : 'texto-ok'}">${p.semanasHistorial}</td><td class="num">${cantidad(p.promedio4)}</td></tr>`).join('')}</tbody>
      </table></div>
    </section>`;
}

async function serie(cont, id) {
  let s;
  try {
    s = await api.get(`/proyecciones/productos/${id}`);
  } catch (e) {
    notificar(e.message, 'error');
    return;
  }
  cont.querySelector('#py-titulo').textContent = `Historial y proyección · ${s.producto}`;
  const etiquetas = [...s.historial.map((h) => fechaCorta(h.semana)), ...s.proyeccion.map((p) => fechaCorta(p.inicio))];
  const n = s.historial.length;
  const vacio = (k) => Array(k).fill(null);
  // La línea proyectada arranca en la última semana real para que se vea continua.
  const ultimo = n ? Number(s.historial[n - 1].cantidad) : null;
  const datos = {
    labels: etiquetas,
    datasets: [
      { label: 'Vendido', data: [...s.historial.map((h) => Number(h.cantidad)), ...vacio(s.proyeccion.length)], borderColor: css('--tinta'), backgroundColor: css('--tinta'), borderWidth: 2, pointRadius: 0, tension: 0.25 },
      { label: 'Proyectado', data: [...vacio(Math.max(0, n - 1)), ultimo, ...s.proyeccion.map((p) => Number(p.cantidad))], borderColor: css('--acento'), backgroundColor: css('--acento'), borderWidth: 2, borderDash: [6, 4], pointRadius: 3, tension: 0.25 },
      { label: 'Límite superior', data: [...vacio(Math.max(0, n - 1)), ultimo, ...s.proyeccion.map((p) => Number(p.superior))], borderColor: 'transparent', backgroundColor: 'rgba(180, 83, 31, .14)', pointRadius: 0, fill: '+1' },
      { label: 'Límite inferior', data: [...vacio(Math.max(0, n - 1)), ultimo, ...s.proyeccion.map((p) => Number(p.inferior))], borderColor: 'transparent', pointRadius: 0, fill: false },
    ],
  };
  grafico?.destroy();
  grafico = new Chart(cont.querySelector('#py-grafico'), {
    type: 'line',
    data: datos,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { font: fuente, color: css('--suave'), boxWidth: 12, filter: (i) => !i.text.startsWith('Límite inferior') } },
        tooltip: {
          backgroundColor: css('--tinta'),
          bodyFont: fuente,
          titleFont: { ...fuente, weight: '600' },
          filter: (i) => i.raw != null && !(i.datasetIndex > 0 && i.dataIndex === n - 1),
          callbacks: { label: (c) => `${c.dataset.label}: ${cantidad(c.parsed.y)} ${s.unidad}` },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: css('--suave'), font: fuente, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 } },
        y: { beginAtZero: true, grid: { color: css('--linea') }, ticks: { color: css('--suave'), font: fuente } },
      },
    },
  });
}
