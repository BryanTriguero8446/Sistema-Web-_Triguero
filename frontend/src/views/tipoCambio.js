// Tipo de cambio (sección 4.6): registro y consulta de la cotización del dólar,
// con historial, variación diaria y gráfico. El administrador registra a mano
// o lee el Tipo de Cambio Oficial publicado por el BCB.
import { Chart, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Filler } from 'chart.js';
import { api } from '../api/http.js';
import { notificar } from '../ui/notificacion.js';
import { icono } from '../ui/iconos.js';
import { tc, porcentaje, variacion, fechaCorta, fechaLarga, escapar } from '../ui/formato.js';
import { abrirModal, ErrorFormulario, numero, hoyIso } from '../ui/modal.js';
import { mostrarTipoCambio } from '../router.js';

Chart.register(LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Filler);

const TIPOS = { OFICIAL: 'Oficial', REFERENCIAL: 'Referencial', NEGOCIADO: 'Negociado' };
const PERIODOS = [
  [30, '30 días'],
  [90, '3 meses'],
  [365, '1 año'],
];
const filtro = { dias: 90, tipo: 'OFICIAL' };
let grafico = null;
let esAdmin = false;

export function vistaTipoCambio(area, _modulo, usuario) {
  esAdmin = usuario?.rol === 'ADMINISTRADOR';
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Tipo de cambio</h1>
          <p class="modulo__sub">Cotización del dólar estadounidense. El valor oficial vigente se usa para los productos importados.</p>
        </div>
        ${
          esAdmin
            ? `<div class="modulo__acciones">
                <button type="button" class="boton boton--sec" id="tc-bcb">${icono('cambio', 'ico ico--sm')} Actualizar desde el BCB</button>
                <button type="button" class="boton" id="tc-nuevo">${icono('mas', 'ico ico--sm')} Registrar</button>
              </div>`
            : ''
        }
      </header>
      <div class="kpis kpis--tres" id="tc-kpis"></div>
      <section class="tarjeta aparece" style="--i:3">
        <header class="tarjeta__cab">
          <div>
            <h2 class="tarjeta__titulo">Evolución</h2>
            <p class="tarjeta__sub" id="tc-sub">Valor de venta por día</p>
          </div>
          <div class="chips" role="group" aria-label="Periodo">
            ${PERIODOS.map(([d, t]) => `<button type="button" class="chip ${filtro.dias === d ? 'es-activo' : ''}" data-dias="${d}" aria-pressed="${filtro.dias === d}">${t}</button>`).join('')}
          </div>
        </header>
        <div class="grafico grafico--tc"><canvas id="tc-graf" aria-label="Gráfico del tipo de cambio" role="img"></canvas></div>
      </section>
      <section class="tarjeta aparece" style="--i:4">
        <header class="tarjeta__cab">
          <div><h2 class="tarjeta__titulo">Historial</h2></div>
          <div class="chips" role="group" aria-label="Tipo">
            ${[['OFICIAL', 'Oficial'], ['', 'Todos']].map(([v, t]) => `<button type="button" class="chip ${filtro.tipo === v ? 'es-activo' : ''}" data-tipo="${v}" aria-pressed="${filtro.tipo === v}">${t}</button>`).join('')}
          </div>
        </header>
        <div id="tc-tabla"></div>
      </section>
      <div id="tc-capa"></div>
    </section>`;

  area.querySelectorAll('[data-dias]').forEach((b) =>
    b.addEventListener('click', () => {
      filtro.dias = Number(b.dataset.dias);
      marcar(area, '[data-dias]', b);
      cargar(area);
    }),
  );
  area.querySelectorAll('[data-tipo]').forEach((b) =>
    b.addEventListener('click', () => {
      filtro.tipo = b.dataset.tipo;
      marcar(area, '[data-tipo]', b);
      cargar(area);
    }),
  );
  area.querySelector('#tc-nuevo')?.addEventListener('click', () => formulario(area));
  area.querySelector('#tc-bcb')?.addEventListener('click', (e) => desdeBcb(area, e.currentTarget));
  cargar(area);
}

function marcar(area, selector, activo) {
  area.querySelectorAll(selector).forEach((x) => {
    x.classList.toggle('es-activo', x === activo);
    x.setAttribute('aria-pressed', String(x === activo));
  });
}

async function cargar(area) {
  const tabla = area.querySelector('#tc-tabla');
  tabla.innerHTML = '<div class="es-cargando" style="padding:1rem 0"><span class="hueso"></span><span class="hueso"></span></div>';
  const qs = new URLSearchParams({ desde: hoyIso(-filtro.dias), hasta: hoyIso() });
  let todos;
  try {
    // La serie (KPI y gráfico) es siempre la oficial; la tabla respeta el filtro de tipo.
    todos = await api.get(`/tipos-cambio?${qs}`);
  } catch (e) {
    tabla.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  const oficial = todos.filter((r) => r.tipo === 'OFICIAL');
  pintarKpis(area, oficial);
  dibujar(area.querySelector('#tc-graf'), [...oficial].reverse());
  area.querySelector('#tc-sub').textContent = oficial.length
    ? `Tipo de cambio oficial · ${oficial.length} ${oficial.length === 1 ? 'registro' : 'registros'} en el periodo`
    : 'Sin registros oficiales en el periodo';
  pintarTabla(tabla, filtro.tipo ? todos.filter((r) => r.tipo === filtro.tipo) : todos);
}

function pintarKpis(area, oficial) {
  const cont = area.querySelector('#tc-kpis');
  const [actual, anterior] = oficial;
  const valores = oficial.map((r) => Number(r.valorVenta));
  const v = actual && anterior ? variacion(actual.valorVenta, anterior.valorVenta) : null;
  const tarjeta = (etq, valor, nota, i, tono = '') => `
    <article class="tarjeta kpi ${tono} aparece" style="--i:${i}">
      <p class="kpi__etq">${etq}</p>
      <p class="kpi__valor">${valor}</p>
      ${nota}
    </article>`;
  cont.innerHTML = actual
    ? tarjeta('Oficial vigente', `Bs ${tc(actual.valorVenta)}`, `<span class="kpi__nota">${fechaLarga(actual.fecha)}</span>`, 0) +
      tarjeta(
        'Variación',
        v === null ? '—' : porcentaje(v, 2),
        `<span class="kpi__nota">${anterior ? `frente a Bs ${tc(anterior.valorVenta)} del ${fechaCorta(anterior.fecha)}` : 'Sin registro anterior'}</span>`,
        1,
        v > 0 ? 'kpi--alerta' : '',
      ) +
      tarjeta('Mínimo y máximo', `${tc(Math.min(...valores))} – ${tc(Math.max(...valores))}`, `<span class="kpi__nota">En los últimos ${filtro.dias} días</span>`, 2)
    : `<div class="tarjeta vacio aparece" style="grid-column:1/-1"><p>No hay un tipo de cambio oficial registrado en este periodo.${esAdmin ? ' Regístrelo o actualícelo desde el BCB.' : ''}</p></div>`;
}

function pintarTabla(cont, filas) {
  if (!filas.length) {
    cont.innerHTML = '<div class="vacio"><p>No hay registros en el periodo seleccionado.</p></div>';
    return;
  }
  // Variación contra el registro anterior del mismo tipo (la lista viene de la más reciente a la más antigua).
  const siguiente = (i) => filas.slice(i + 1).find((x) => x.tipo === filas[i].tipo);
  cont.innerHTML = `
    <div class="tabla-env">
      <table class="tabla">
        <thead><tr>
          <th scope="col">Fecha</th><th scope="col">Tipo</th><th scope="col" class="num">Compra</th>
          <th scope="col" class="num">Venta</th><th scope="col" class="num">Variación</th>
          <th scope="col">Fuente</th><th scope="col">Registró</th>
        </tr></thead>
        <tbody>
          ${filas
            .map((r, i) => {
              const ant = siguiente(i);
              const v = ant ? variacion(r.valorVenta, ant.valorVenta) : null;
              return `
              <tr>
                <th scope="row">${fechaCorta(r.fecha)} <small class="suave">${r.fecha.slice(0, 4)}</small></th>
                <td><span class="etiqueta">${TIPOS[r.tipo] || r.tipo}</span></td>
                <td class="num mono">${tc(r.valorCompra)}</td>
                <td class="num mono"><strong>${tc(r.valorVenta)}</strong></td>
                <td class="num"><span class="tendencia ${v > 0 ? 'es-sube' : v < 0 ? 'es-baja' : ''}">${v === null ? '—' : porcentaje(v, 2)}</span></td>
                <td>${escapar(r.fuente)}${r.observacion ? `<small class="suave bloque">${escapar(r.observacion)}</small>` : ''}</td>
                <td class="suave">${escapar(r.usuario)}</td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
}

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

function dibujar(canvas, serie) {
  grafico?.destroy();
  grafico = null;
  if (!canvas || !serie.length) return;
  const fuente = { family: css('--fuente') || 'IBM Plex Sans', size: 11 };
  grafico = new Chart(canvas, {
    type: 'line',
    data: {
      labels: serie.map((r) => fechaCorta(r.fecha)),
      datasets: [
        {
          data: serie.map((r) => Number(r.valorVenta)),
          borderColor: css('--acento') || '#b5562b',
          backgroundColor: 'rgba(181, 86, 43, .08)',
          fill: true,
          cubicInterpolationMode: 'monotone',
          pointRadius: serie.length > 40 ? 0 : 3,
          pointHoverRadius: 5,
          borderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 500 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (c) => ` Bs ${tc(c.parsed.y)} por dólar` } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: css('--suave'), font: fuente, maxTicksLimit: 8 } },
        y: {
          border: { display: false },
          grid: { color: css('--linea') },
          ticks: { color: css('--suave'), font: fuente, maxTicksLimit: 5, callback: (v) => tc(v) },
        },
      },
    },
  });
}

function formulario(area) {
  abrirModal(area.querySelector('#tc-capa'), {
    titulo: 'Registrar tipo de cambio',
    boton: 'Registrar',
    cuerpo: `
      <div class="rejilla-transporte">
        <label>Fecha *<input type="date" name="fecha" max="${hoyIso()}" value="${hoyIso()}" required /></label>
        <label>Tipo *
          <select name="tipo">${Object.entries(TIPOS).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
        </label>
        <label>Compra (Bs por $) *<input name="valorCompra" inputmode="decimal" placeholder="12,00" required /></label>
        <label>Venta (Bs por $) *<input name="valorVenta" inputmode="decimal" placeholder="12,07" required /></label>
      </div>
      <label>Fuente *<input name="fuente" maxlength="100" value="BCB (manual)" required /></label>
      <label>Observación<input name="observacion" maxlength="200" /></label>
      <p class="nota-campo">Solo hay un tipo de cambio oficial por día: si ya existe, se reemplaza.</p>`,
    enviar: async (d) => {
      const compra = numero(d.valorCompra);
      const venta = numero(d.valorVenta);
      if (!d.fecha) throw new ErrorFormulario('Indique la fecha.');
      if (!(compra > 0) || !(venta > 0)) throw new ErrorFormulario('Ingrese valores de compra y venta mayores a cero.');
      if (compra > venta) throw new ErrorFormulario('El valor de compra no puede ser mayor que el de venta.');
      if (!d.fuente.trim()) throw new ErrorFormulario('Indique la fuente.');
      await api.post('/tipos-cambio', { fecha: d.fecha, tipo: d.tipo, valorCompra: compra, valorVenta: venta, fuente: d.fuente, observacion: d.observacion });
      notificar(`Tipo de cambio del ${fechaCorta(d.fecha)} registrado`);
      cargar(area);
      refrescarChip();
    },
  });
}

async function desdeBcb(area, boton) {
  boton.disabled = true;
  const texto = boton.innerHTML;
  boton.textContent = 'Consultando al BCB…';
  try {
    const r = await api.post('/tipos-cambio/bcb');
    notificar(r.mensaje, r.estado === 'ERROR' ? 'error' : 'ok', r.estado === 'ERROR' ? 7000 : 4500);
    if (r.estado === 'ACTUALIZADO') {
      cargar(area);
      refrescarChip();
    }
  } catch (e) {
    notificar(e.message, 'error');
  } finally {
    boton.disabled = false;
    boton.innerHTML = texto;
  }
}

async function refrescarChip() {
  try {
    mostrarTipoCambio(await api.get('/tipos-cambio/vigente'));
  } catch {
    /* el chip conserva el último valor */
  }
}
