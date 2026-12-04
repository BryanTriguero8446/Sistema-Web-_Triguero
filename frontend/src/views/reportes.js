// Reportes gerenciales del periodo: ventas por día, productos más vendidos,
// categorías, canales y formas de pago, vendedores, clientes, compras por
// proveedor, inventario valorado y cartera. Cada tabla se exporta a CSV.
// La utilidad, las compras y las cuentas por pagar solo las ve el administrador.
import { Chart, BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend, DoughnutController, ArcElement } from 'chart.js';
import { api } from '../api/http.js';
import { bs, bsCorto, cantidad, fechaCorta, escapar } from '../ui/formato.js';
import { hoyIso } from '../ui/modal.js';
import { kpi, descargarCsv } from '../ui/comun.js';

Chart.register(BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend, DoughnutController, ArcElement);

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const fuente = { family: "'IBM Plex Sans', system-ui, sans-serif", size: 12 };
const sinMovimiento = matchMedia('(prefers-reduced-motion: reduce)').matches;
const NOMBRES = { MOSTRADOR: 'Mostrador', TELEFONO: 'Teléfono', WHATSAPP: 'WhatsApp', CONTADO: 'Contado', TRANSFERENCIA: 'Transferencia', CREDITO: 'Crédito' };
const PALETA = ['--acento', '--tinta', '--barra', '--alerta', '--ok', '--suave'];

const primerDiaMes = () => `${hoyIso().slice(0, 8)}01`;
const periodo = { desde: primerDiaMes(), hasta: hoyIso() };
const graficos = [];

const atajos = [
  ['mes', 'Este mes', () => [primerDiaMes(), hoyIso()]],
  ['30', 'Últimos 30 días', () => [hoyIso(-29), hoyIso()]],
  ['90', 'Últimos 90 días', () => [hoyIso(-89), hoyIso()]],
  ['anio', 'Este año', () => [`${hoyIso().slice(0, 4)}-01-01`, hoyIso()]],
];

export function vistaReportes(area) {
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Reportes</h1>
          <p class="modulo__sub">Indicadores de ventas, inventario y cartera del periodo elegido. Exporte cada tabla a CSV.</p>
        </div>
      </header>
      <section class="tarjeta aparece" style="--i:1">
        <div class="filtros filtros--kardex">
          <label class="etq-campo">Desde<input type="date" id="rp-desde" value="${periodo.desde}" max="${hoyIso()}" /></label>
          <label class="etq-campo">Hasta<input type="date" id="rp-hasta" value="${periodo.hasta}" max="${hoyIso()}" /></label>
          <div class="chips" role="group" aria-label="Periodos rápidos">
            ${atajos.map(([v, t]) => `<button type="button" class="chip" data-atajo="${v}">${t}</button>`).join('')}
          </div>
        </div>
      </section>
      <div id="rp-cuerpo"></div>
    </section>`;
  const desde = area.querySelector('#rp-desde');
  const hasta = area.querySelector('#rp-hasta');
  const aplicar = () => {
    periodo.desde = desde.value || primerDiaMes();
    periodo.hasta = hasta.value || hoyIso();
    cargar(area);
  };
  desde.addEventListener('change', aplicar);
  hasta.addEventListener('change', aplicar);
  area.querySelectorAll('[data-atajo]').forEach((b) =>
    b.addEventListener('click', () => {
      const [d, h] = atajos.find((a) => a[0] === b.dataset.atajo)[2]();
      desde.value = d;
      hasta.value = h;
      aplicar();
    }),
  );
  cargar(area);
}

async function cargar(area) {
  const cont = area.querySelector('#rp-cuerpo');
  cont.innerHTML = '<div class="tarjeta es-cargando"><span class="hueso hueso--sm"></span><span class="hueso"></span><span class="hueso"></span></div>';
  let r;
  try {
    r = await api.get(`/reportes?desde=${periodo.desde}&hasta=${periodo.hasta}`);
  } catch (e) {
    cont.innerHTML = `<div class="tarjeta vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  graficos.splice(0).forEach((g) => g.destroy());
  const admin = r.conUtilidad;
  const t = r.totales;
  const variacionTxt = Number(t.totalAnterior) > 0 ? `${(((t.total - t.totalAnterior) / t.totalAnterior) * 100).toFixed(1).replace('.', ',')} % vs. periodo anterior` : 'sin ventas en el periodo anterior';
  const nombre = (n) => NOMBRES[n] || n;

  cont.innerHTML = `
    <div class="kpis aparece">
      ${kpi('Ventas', bs(t.total), `${t.ventas} ventas · ${variacionTxt}`)}
      ${kpi('Ticket promedio', bs(t.ticketPromedio), t.anuladas ? `${t.anuladas} anuladas` : 'sin anulaciones')}
      ${admin ? kpi('Utilidad bruta', bs(t.utilidad), Number(t.total) > 0 ? `margen ${((t.utilidad / t.total) * 100).toFixed(1).replace('.', ',')} %` : '') : kpi('Descuentos', bs(t.descuentos), 'otorgados en el periodo')}
      ${admin ? kpi('Compras', bs(t.compras), 'recibidas y pendientes') : kpi('Por cobrar', bs(r.cartera.porCobrar), `vencido ${bs(r.cartera.cobrarVencido)}`)}
    </div>
    <section class="tarjeta aparece" style="--i:1">
      <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo">Ventas por día</h2><p class="tarjeta__sub">${fechaCorta(r.desde)} – ${fechaCorta(r.hasta)}</p></div>
        <button type="button" class="boton boton--sec boton--sm" data-csv="dias">Exportar CSV</button></header>
      <div class="grafico"><canvas id="rp-g-dias" aria-label="Ventas por día"></canvas></div>
    </section>
    <div class="rejilla-graficos aparece" style="--i:2">
      ${tarjetaTabla('productos', 'Productos más vendidos', ['Producto', 'Cantidad', 'Importe', ...(admin ? ['Utilidad'] : [])],
        r.productos.map((p) => [`<strong>${escapar(p.producto)}</strong><small class="suave bloque">${escapar(p.codigo)}</small>`, `${cantidad(p.cantidad)} ${escapar(p.unidad)}`, bs(p.importe), ...(admin ? [bs(p.utilidad)] : [])]))}
      <section class="tarjeta">
        <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo">Ventas por categoría</h2></div><button type="button" class="boton boton--sec boton--sm" data-csv="categorias">CSV</button></header>
        <div class="grafico"><canvas id="rp-g-cat" aria-label="Ventas por categoría"></canvas></div>
      </section>
      ${tarjetaTabla('canales', 'Canal de venta', ['Canal', 'Ventas', 'Importe', ...(admin ? ['Utilidad'] : [])], r.canales.map((g) => fila(g, admin, nombre)))}
      ${tarjetaTabla('pagos', 'Forma de pago', ['Forma', 'Ventas', 'Importe', ...(admin ? ['Utilidad'] : [])], r.pagos.map((g) => fila(g, admin, nombre)))}
      ${tarjetaTabla('vendedores', 'Ventas por usuario', ['Usuario', 'Ventas', 'Importe', ...(admin ? ['Utilidad'] : [])], r.vendedores.map((g) => fila(g, admin)))}
      ${tarjetaTabla('clientes', 'Principales clientes', ['Cliente', 'Ventas', 'Importe', ...(admin ? ['Utilidad'] : [])], r.clientes.map((g) => fila(g, admin)))}
      ${admin ? tarjetaTabla('proveedores', 'Compras por proveedor', ['Proveedor', 'Compras', 'Total Bs'], r.proveedores.map((g) => [escapar(g.nombre), g.cantidad, bs(g.importe)])) : ''}
      ${tarjetaTabla('inventario', 'Inventario valorado (costo promedio)', ['Categoría', 'Productos', 'Valor', 'Bajo mínimo'],
        r.inventario.map((i) => [escapar(i.categoria), i.productos, bs(i.valor), i.bajoMinimo ? `<span class="texto-peligro">${i.bajoMinimo}</span>` : '0']),
        `Total ${bs(r.inventario.reduce((s, i) => s + Number(i.valor), 0))}`)}
      ${tarjetaTabla('criticos', 'Productos en o bajo el stock mínimo', ['Producto', 'Stock', 'Mínimo'],
        r.criticos.map((c) => [`<strong>${escapar(c.producto)}</strong><small class="suave bloque">${escapar(c.codigo)}</small>`, `<span class="texto-peligro">${cantidad(c.stock)} ${escapar(c.unidad)}</span>`, cantidad(c.minimo)]))}
      <section class="tarjeta">
        <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo">Cartera</h2><p class="tarjeta__sub">Saldos al día de hoy</p></div></header>
        <dl class="ficha">
          <div class="ficha__fila"><dt>Por cobrar</dt><dd>${bs(r.cartera.porCobrar)}${Number(r.cartera.cobrarVencido) > 0 ? ` · <span class="texto-peligro">vencido ${bs(r.cartera.cobrarVencido)}</span>` : ''}</dd></div>
          ${admin ? `<div class="ficha__fila"><dt>Por pagar</dt><dd>${bs(r.cartera.porPagar)}${Number(r.cartera.pagarVencido) > 0 ? ` · <span class="texto-peligro">vencido ${bs(r.cartera.pagarVencido)}</span>` : ''}</dd></div>` : ''}
        </dl>
      </section>
    </div>`;

  graficoDias(cont.querySelector('#rp-g-dias'), r.porDia, admin);
  graficoCategorias(cont.querySelector('#rp-g-cat'), r.categorias);

  const csv = {
    dias: () => ['ventas-por-dia', ['Fecha', 'Ventas', 'Importe', ...(admin ? ['Utilidad'] : [])], r.porDia.map((d) => [d.fecha, d.ventas, d.total, ...(admin ? [d.utilidad] : [])])],
    productos: () => ['productos-mas-vendidos', ['Código', 'Producto', 'Unidad', 'Cantidad', 'Importe', ...(admin ? ['Utilidad'] : [])], r.productos.map((p) => [p.codigo, p.producto, p.unidad, p.cantidad, p.importe, ...(admin ? [p.utilidad] : [])])],
    categorias: () => grupoCsv('ventas-por-categoria', 'Categoría', r.categorias, admin),
    canales: () => grupoCsv('ventas-por-canal', 'Canal', r.canales, admin, nombre),
    pagos: () => grupoCsv('ventas-por-forma-de-pago', 'Forma de pago', r.pagos, admin, nombre),
    vendedores: () => grupoCsv('ventas-por-usuario', 'Usuario', r.vendedores, admin),
    clientes: () => grupoCsv('principales-clientes', 'Cliente', r.clientes, admin),
    proveedores: () => ['compras-por-proveedor', ['Proveedor', 'Compras', 'Total Bs'], r.proveedores.map((g) => [g.nombre, g.cantidad, g.importe])],
    inventario: () => ['inventario-valorado', ['Categoría', 'Productos', 'Unidades', 'Valor Bs', 'Bajo mínimo'], r.inventario.map((i) => [i.categoria, i.productos, i.unidades, i.valor, i.bajoMinimo])],
    criticos: () => ['stock-minimo', ['Código', 'Producto', 'Unidad', 'Stock', 'Mínimo'], r.criticos.map((c) => [c.codigo, c.producto, c.unidad, c.stock, c.minimo])],
  };
  cont.querySelectorAll('[data-csv]').forEach((b) =>
    b.addEventListener('click', () => {
      const [nombreArchivo, columnas, filas] = csv[b.dataset.csv]();
      descargarCsv(`${nombreArchivo}_${r.desde}_${r.hasta}.csv`, columnas, filas.map((f) => f.map((v) => (typeof v === 'number' ? String(v).replace('.', ',') : v))));
    }),
  );
}

const fila = (g, admin, nombre = (n) => n) => [escapar(nombre(g.nombre)), g.cantidad, bs(g.importe), ...(admin ? [bs(g.utilidad)] : [])];
const grupoCsv = (archivo, col, lista, admin, nombre = (n) => n) => [archivo, [col, 'Ventas', 'Importe', ...(admin ? ['Utilidad'] : [])], lista.map((g) => [nombre(g.nombre), g.cantidad, g.importe, ...(admin ? [g.utilidad] : [])])];

function tarjetaTabla(clave, titulo, columnas, filas, pie = '') {
  return `
    <section class="tarjeta">
      <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo">${titulo}</h2>${pie ? `<p class="tarjeta__sub">${pie}</p>` : ''}</div>
        ${filas.length ? `<button type="button" class="boton boton--sec boton--sm" data-csv="${clave}">CSV</button>` : ''}</header>
      ${
        filas.length
          ? `<div class="tabla-env"><table class="tabla">
              <thead><tr>${columnas.map((c, i) => `<th scope="col" class="${i ? 'num' : ''}">${c}</th>`).join('')}</tr></thead>
              <tbody>${filas.map((f) => `<tr>${f.map((v, i) => (i ? `<td class="num">${v}</td>` : `<th scope="row">${v}</th>`)).join('')}</tr>`).join('')}</tbody>
            </table></div>`
          : '<div class="vacio"><p>Sin datos en el periodo.</p></div>'
      }
    </section>`;
}

function opcionesBase() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: sinMovimiento ? false : { duration: 600 },
    plugins: {
      legend: { labels: { font: fuente, color: css('--suave'), boxWidth: 12 } },
      tooltip: { backgroundColor: css('--tinta'), titleFont: { ...fuente, weight: '600' }, bodyFont: fuente, padding: 10, cornerRadius: 8 },
    },
  };
}

function graficoDias(canvas, dias, admin) {
  const datasets = [
    { type: 'bar', label: 'Ventas', data: dias.map((d) => Number(d.total)), backgroundColor: css('--acento'), borderRadius: 4, maxBarThickness: 28, order: 2 },
  ];
  if (admin) {
    datasets.push({ type: 'line', label: 'Utilidad', data: dias.map((d) => Number(d.utilidad)), borderColor: css('--tinta'), backgroundColor: css('--tinta'), borderWidth: 2, pointRadius: dias.length > 45 ? 0 : 2, tension: 0.3, order: 1 });
  }
  const base = opcionesBase();
  graficos.push(
    new Chart(canvas, {
      data: { labels: dias.map((d) => fechaCorta(d.fecha)), datasets },
      options: {
        ...base,
        interaction: { mode: 'index', intersect: false },
        plugins: { ...base.plugins, legend: { display: admin, ...base.plugins.legend }, tooltip: { ...base.plugins.tooltip, callbacks: { label: (c) => `${c.dataset.label}: ${bs(c.parsed.y)}` } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: css('--suave'), font: fuente, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 } },
          y: { beginAtZero: true, grid: { color: css('--linea') }, ticks: { color: css('--suave'), font: fuente, callback: (v) => bsCorto(v) } },
        },
      },
    }),
  );
}

function graficoCategorias(canvas, categorias) {
  if (!categorias.length) {
    canvas.parentElement.innerHTML = '<div class="vacio"><p>Sin ventas de productos en el periodo.</p></div>';
    return;
  }
  const base = opcionesBase();
  graficos.push(
    new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: categorias.map((c) => c.nombre),
        datasets: [{ data: categorias.map((c) => Number(c.importe)), backgroundColor: categorias.map((_, i) => css(PALETA[i % PALETA.length])), borderWidth: 2, borderColor: css('--superficie') }],
      },
      options: {
        ...base,
        cutout: '62%',
        plugins: { ...base.plugins, legend: { position: 'right', ...base.plugins.legend }, tooltip: { ...base.plugins.tooltip, callbacks: { label: (c) => `${c.label}: ${bs(c.parsed)}` } } },
      },
    }),
  );
}
