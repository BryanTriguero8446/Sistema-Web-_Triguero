// Panel principal (Tabla 46 y sección 4.8.5):
// indicadores del día, ventas de la semana, alertas de stock mínimo,
// tipo de cambio vigente y demanda proyectada de la semana siguiente.
import {
  Chart,
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  CategoryScale,
  LinearScale,
  Tooltip,
} from 'chart.js';
import { api } from '../api/http.js';
import { panelDemo } from '../api/demo.js';
import { mostrarTipoCambio } from '../router.js';
import { icono } from '../ui/iconos.js';
import {
  bs,
  bsCorto,
  cantidad,
  porcentaje,
  variacion,
  fechaLarga,
  fechaCorta,
  diaSemana,
  saludo,
  escapar,
} from '../ui/formato.js';

Chart.register(BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip);

const sinMovimiento = matchMedia('(prefers-reduced-motion: reduce)').matches;
let grafico = null;

export async function vistaPanel(area, _modulo, usuario) {
  area.innerHTML = esqueleto(usuario);

  let datos;
  let demo = false;
  try {
    datos = await api.get('/panel/resumen');
  } catch (e) {
    if (!import.meta.env.DEV || !e.esDeConexion) {
      area.querySelector('#panel-cuerpo').innerHTML = estadoError();
      area.querySelector('#reintentar')?.addEventListener('click', () => vistaPanel(area, _modulo, usuario));
      return;
    }
    datos = panelDemo();
    demo = true;
  }
  pintar(area, datos, demo, usuario);
}

/* ---------- estructura ---------- */

function accionesRapidas(rol) {
  if (rol === 'ALMACEN') {
    return `
      <a class="boton boton--sec" href="#/kardex">${icono('kardex', 'ico ico--sm')} Ver Kardex</a>
      <a class="boton" href="#/compras">${icono('compras', 'ico ico--sm')} Recibir compra</a>`;
  }
  return `
    <a class="boton boton--sec" href="#/cotizador">${icono('cotizador', 'ico ico--sm')} Nueva cotización</a>
    <a class="boton" href="#/ventas">${icono('mas', 'ico ico--sm')} Nueva venta</a>`;
}

function esqueleto(usuario) {
  const nombre = String(usuario?.nombre || '').split(' ')[0];
  return `
    <section class="panel">
      <header class="panel__cab aparece">
        <div>
          <p class="panel__fecha" id="panel-fecha">&nbsp;</p>
          <h1 class="panel__titulo">${saludo()}${nombre ? `, ${escapar(nombre)}` : ''}</h1>
        </div>
        <div class="panel__acciones">${accionesRapidas(usuario?.rol)}</div>
      </header>
      <div id="panel-aviso"></div>
      <div id="panel-cuerpo">
        <div class="kpis">${'<div class="tarjeta kpi es-cargando"><span class="hueso hueso--sm"></span><span class="hueso hueso--lg"></span><span class="hueso"></span></div>'.repeat(4)}</div>
        <div class="rejilla">
          <div class="tarjeta es-cargando" style="min-height:320px"><span class="hueso hueso--sm"></span></div>
          <div class="tarjeta es-cargando" style="min-height:320px"><span class="hueso hueso--sm"></span></div>
        </div>
      </div>
    </section>`;
}

function pintar(area, d, demo, usuario) {
  area.querySelector('#panel-fecha').textContent = fechaLarga(d.fecha);
  mostrarTipoCambio(d.tipoCambio);

  if (demo) {
    area.querySelector('#panel-aviso').innerHTML = `
      <div class="aviso aparece" role="status">
        <strong>Datos de demostración.</strong>
        El backend no está disponible; los valores son ilustrativos.
      </div>`;
  }

  // El vendedor no accede al historial de ventas: ve solo sus cotizaciones y pedidos.
  if (!d.ventasHoy && d.comercial) {
    const c = d.comercial;
    area.querySelector('#panel-cuerpo').innerHTML = `
      <div class="kpis">
        ${kpi({ etiqueta: 'Mis cotizaciones de hoy', valor: cantidad(c.cotizacionesHoy), contar: c.cotizacionesHoy, formato: 'n', nota: `<span class="kpi__nota">Monto cotizado <strong>${bs(c.montoCotizadoHoy)}</strong></span>`, i: 0 })}
        ${kpi({ etiqueta: 'Cotizaciones pendientes', valor: cantidad(c.cotizacionesPendientes), contar: c.cotizacionesPendientes, formato: 'n', nota: '<a class="kpi__nota kpi__enlace kpi__enlace--neutro" href="#/cotizador">Vigentes por 24 horas</a>', i: 1 })}
        ${kpi({ etiqueta: 'Mis pedidos por validar', valor: cantidad(c.pedidosPorValidar), contar: c.pedidosPorValidar, formato: 'n', nota: '<a class="kpi__nota kpi__enlace kpi__enlace--neutro" href="#/pedidos">Ver mis pedidos</a>', i: 2 })}
        ${kpiStock(d)}
      </div>
      <div class="rejilla rejilla--par">
        ${tarjetaAlertas(d)}
        ${tarjetaDeudas(d.deudas, true)}
      </div>
      ${tarjetaDemanda(d)}`;
    area.querySelectorAll('[data-contar]').forEach(contar);
    return;
  }

  // Almacén: entregas y stock, sin ventas ni cartera.
  if (!d.ventasHoy && d.despachos) {
    const x = d.despachos;
    area.querySelector('#panel-cuerpo').innerHTML = `
      <div class="kpis">
        ${kpi({ etiqueta: 'Despachos programados', valor: cantidad(x.programados), contar: x.programados, formato: 'n', tono: x.atrasados ? 'kpi--peligro' : '', nota: x.atrasados ? `<a class="kpi__nota kpi__enlace" href="#/despachos">${x.atrasados} con fecha vencida ${icono('flecha', 'ico ico--xs')}</a>` : '<span class="kpi__nota">Sin entregas atrasadas</span>', i: 0 })}
        ${kpi({ etiqueta: 'En ruta', valor: cantidad(x.enRuta), contar: x.enRuta, formato: 'n', nota: '<span class="kpi__nota">Entregas en camino</span>', i: 1 })}
        ${kpi({ etiqueta: 'Pedidos por programar', valor: cantidad(x.porProgramar), contar: x.porProgramar, formato: 'n', tono: x.porProgramar ? 'kpi--alerta' : '', nota: '<a class="kpi__nota kpi__enlace kpi__enlace--neutro" href="#/despachos">Validados sin despacho</a>', i: 2 })}
        ${kpiStock(d)}
      </div>
      <div class="rejilla rejilla--par">
        ${tarjetaDespachos(x)}
        ${tarjetaAlertas(d)}
      </div>
      ${tarjetaDemanda(d)}`;
    area.querySelectorAll('[data-contar]').forEach(contar);
    return;
  }

  const verMargen = usuario?.rol === 'ADMINISTRADOR';
  area.querySelector('#panel-cuerpo').innerHTML = `
    <div class="kpis">
      ${kpiVentas(d)}
      ${verMargen ? kpiUtilidad(d) : kpiNroVentas(d)}
      ${kpiCuentas(d)}
      ${kpiStock(d)}
    </div>
    <div class="rejilla">
      ${tarjetaVentas(d, verMargen)}
      ${tarjetaAlertas(d)}
    </div>
    <div class="rejilla rejilla--par">
      ${d.despachos ? tarjetaDespachos(d.despachos) : ''}
      ${tarjetaDeudas(d.deudas, false)}
    </div>
    ${tarjetaDemanda(d)}`;

  area.querySelectorAll('[data-contar]').forEach(contar);
  dibujarGrafico(area.querySelector('#graf-ventas'), d.ventasUltimos7Dias, verMargen);
}

/* ---------- indicadores ---------- */

function tendencia(actual, anterior, texto = 'vs. ayer') {
  const v = variacion(actual, anterior);
  if (v === null) return `<span class="kpi__nota">Sin ventas ayer para comparar</span>`;
  const clase = v > 0 ? 'es-sube' : v < 0 ? 'es-baja' : '';
  return `<span class="kpi__nota"><span class="tendencia ${clase}">${porcentaje(v)}</span> ${texto}</span>`;
}

function kpi({ etiqueta, valor, nota, tono = '', i, contar, formato = 'bs' }) {
  return `
    <article class="tarjeta kpi ${tono} aparece" style="--i:${i}">
      <p class="kpi__etq">${etiqueta}</p>
      <p class="kpi__valor" ${contar !== undefined ? `data-contar="${contar}" data-formato="${formato}"` : ''}>${valor}</p>
      ${nota}
    </article>`;
}

const kpiVentas = (d) =>
  kpi({
    etiqueta: 'Ventas de hoy',
    valor: bs(d.ventasHoy.total),
    contar: d.ventasHoy.total,
    nota: `${tendencia(d.ventasHoy.total, d.ventasAyer.total)}<span class="kpi__sub">${d.ventasHoy.cantidad} ${d.ventasHoy.cantidad === 1 ? 'venta' : 'ventas'}</span>`,
    i: 0,
  });

function kpiUtilidad(d) {
  const margen = Number(d.ventasHoy.total) ? (d.ventasHoy.utilidad / d.ventasHoy.total) * 100 : 0;
  return kpi({
    etiqueta: 'Utilidad de hoy',
    valor: bs(d.ventasHoy.utilidad),
    contar: d.ventasHoy.utilidad,
    nota: `<span class="kpi__nota">Margen bruto <strong>${margen.toFixed(1).replace('.', ',')} %</strong></span>`,
    i: 1,
  });
}

const kpiNroVentas = (d) =>
  kpi({
    etiqueta: 'Ventas registradas hoy',
    valor: cantidad(d.ventasHoy.cantidad),
    contar: d.ventasHoy.cantidad,
    formato: 'n',
    nota: tendencia(d.ventasHoy.cantidad, d.ventasAyer.cantidad),
    i: 1,
  });

function kpiCuentas(d) {
  const c = d.cuentasVencidas;
  const hay = c.cantidad > 0;
  return kpi({
    etiqueta: 'Cuentas por cobrar vencidas',
    valor: bs(c.saldo),
    contar: c.saldo,
    tono: hay ? 'kpi--peligro' : '',
    nota: hay
      ? `<a class="kpi__nota kpi__enlace" href="#/cuentas-cobrar">${c.cantidad} ${c.cantidad === 1 ? 'cuenta' : 'cuentas'} · ${c.clientes} ${c.clientes === 1 ? 'cliente' : 'clientes'} ${icono('flecha', 'ico ico--xs')}</a>`
      : '<span class="kpi__nota">Ningún cliente con deuda vencida</span>',
    i: 2,
  });
}

function kpiStock(d) {
  const n = d.alertasStock.length;
  return kpi({
    etiqueta: 'Productos en stock mínimo',
    valor: cantidad(n),
    contar: n,
    formato: 'n',
    tono: n > 0 ? 'kpi--alerta' : '',
    nota: n > 0 ? '<span class="kpi__nota">Requieren reposición</span>' : '<span class="kpi__nota">Inventario sobre el mínimo</span>',
    i: 3,
  });
}

/* ---------- ventas de la semana ---------- */

function tarjetaVentas(d, verMargen) {
  const total = d.ventasUltimos7Dias.reduce((s, x) => s + Number(x.total), 0);
  return `
    <article class="tarjeta aparece" style="--i:4">
      <header class="tarjeta__cab">
        <div>
          <h2 class="tarjeta__titulo">Ventas de los últimos 7 días</h2>
          <p class="tarjeta__sub">Total de la semana <strong>${bs(total)}</strong></p>
        </div>
        <ul class="leyenda" aria-hidden="true">
          <li><span class="leyenda__m leyenda__m--barra"></span>Ventas</li>
          ${verMargen ? '<li><span class="leyenda__m leyenda__m--linea"></span>Utilidad</li>' : ''}
        </ul>
      </header>
      <div class="grafico"><canvas id="graf-ventas" role="img" aria-label="Ventas diarias de los últimos 7 días"></canvas></div>
    </article>`;
}

function css(nombre) {
  return getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
}

function dibujarGrafico(canvas, serie, verMargen) {
  if (!canvas) return;
  grafico?.destroy();
  const ultimo = serie.length - 1;
  const fuente = { family: "'IBM Plex Sans', system-ui, sans-serif", size: 12 };

  const datasets = [
    {
      type: 'bar',
      label: 'Ventas',
      data: serie.map((x) => Number(x.total)),
      backgroundColor: serie.map((_, i) => (i === ultimo ? css('--acento') : css('--barra'))),
      hoverBackgroundColor: css('--acento'),
      borderRadius: 6,
      borderSkipped: false,
      maxBarThickness: 44,
      order: 2,
    },
  ];
  if (verMargen) {
    datasets.push({
      type: 'line',
      label: 'Utilidad',
      data: serie.map((x) => Number(x.utilidad)),
      borderColor: css('--tinta'),
      backgroundColor: css('--tinta'),
      borderWidth: 2,
      pointRadius: 3,
      pointHoverRadius: 5,
      tension: 0.35,
      order: 1,
    });
  }

  grafico = new Chart(canvas, {
    data: {
      labels: serie.map((x, i) => (i === ultimo ? 'Hoy' : `${diaSemana(x.fecha)} ${fechaCorta(x.fecha).split(' ')[0]}`)),
      datasets,
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: sinMovimiento ? false : { duration: 700, easing: 'easeOutQuart' },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: css('--tinta'),
          titleFont: { ...fuente, weight: '600' },
          bodyFont: fuente,
          padding: 10,
          cornerRadius: 8,
          displayColors: false,
          callbacks: { label: (c) => `${c.dataset.label}: ${bs(c.parsed.y)}` },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { color: css('--suave'), font: fuente },
        },
        y: {
          beginAtZero: true,
          // Sin ventas en la semana, el eje muestra una escala razonable en lugar de "Bs 1".
          suggestedMax: serie.some((x) => Number(x.total) > 0) ? undefined : 1000,
          border: { display: false },
          grid: { color: css('--linea') },
          ticks: { color: css('--suave'), font: fuente, maxTicksLimit: 5, callback: (v) => bsCorto(v) },
        },
      },
    },
  });
}

/* ---------- alertas de stock ---------- */

function tarjetaAlertas(d) {
  const items = d.alertasStock;
  const cuerpo = items.length
    ? `<ul class="alertas">
        ${items
          .map((p) => {
            const pct = Math.max(0, Math.min(100, (Number(p.stockActual) / Number(p.stockMinimo)) * 100));
            const critico = pct < 35;
            return `
            <li class="alerta ${critico ? 'alerta--critica' : ''}">
              <div class="alerta__fila">
                <span class="alerta__nombre">${escapar(p.nombre)}</span>
                <span class="alerta__cant"><strong>${cantidad(p.stockActual)}</strong> / ${cantidad(p.stockMinimo)} ${escapar(p.unidad)}</span>
              </div>
              <div class="medidor" role="meter" aria-valuemin="0" aria-valuemax="${p.stockMinimo}" aria-valuenow="${p.stockActual}"
                   aria-label="Stock de ${escapar(p.nombre)}">
                <span style="--p:${pct}%"></span>
              </div>
            </li>`;
          })
          .join('')}
      </ul>
      <a class="enlace" href="#/compras">Registrar compra ${icono('flecha', 'ico ico--xs')}</a>`
    : vacio('Todos los productos están sobre su stock mínimo.');

  return `
    <article class="tarjeta aparece" style="--i:5">
      <header class="tarjeta__cab">
        <div>
          <h2 class="tarjeta__titulo">Alertas de stock mínimo</h2>
          <p class="tarjeta__sub">Stock actual frente al mínimo definido</p>
        </div>
        ${items.length ? `<span class="insignia insignia--alerta">${icono('alerta', 'ico ico--xs')} ${items.length}</span>` : ''}
      </header>
      ${cuerpo}
    </article>`;
}

/* ---------- despachos pendientes ---------- */

const ESTADO_DESPACHO = { PROGRAMADO: 'Programado', EN_RUTA: 'En ruta' };

function tarjetaDespachos(x) {
  const pendientes = x.programados + x.enRuta;
  const cuerpo = x.proximos.length
    ? `<ul class="lista-panel">
        ${x.proximos
          .map(
            (e) => `
          <li class="lista-panel__item ${e.atrasado ? 'es-atrasado' : ''}">
            <div>
              <strong>${escapar(e.cliente)}</strong>
              <small class="suave bloque">${escapar(e.nroPedido)} · ${escapar(e.destino)}</small>
            </div>
            <div class="lista-panel__der">
              <span class="estado ${e.estado === 'EN_RUTA' ? 'estado--ruta' : e.atrasado ? 'estado--falta' : 'estado--pendiente'}">${e.atrasado && e.estado === 'PROGRAMADO' ? 'Atrasado' : ESTADO_DESPACHO[e.estado]}</span>
              <small class="suave bloque">${fechaCorta(e.fechaProgramada)}</small>
            </div>
          </li>`,
          )
          .join('')}
      </ul>`
    : vacio(x.porProgramar ? 'No hay entregas programadas, pero hay pedidos validados esperando despacho.' : 'No hay entregas pendientes.');
  return `
    <article class="tarjeta aparece" style="--i:7">
      <header class="tarjeta__cab">
        <div>
          <h2 class="tarjeta__titulo">Despachos pendientes</h2>
          <p class="tarjeta__sub">${pendientes} por entregar${x.atrasados ? ` · <strong class="texto-peligro">${x.atrasados} atrasados</strong>` : ''}${x.porProgramar ? ` · ${x.porProgramar} pedidos sin programar` : ''}</p>
        </div>
        <a class="enlace" href="#/despachos">Ver despachos ${icono('flecha', 'ico ico--xs')}</a>
      </header>
      ${cuerpo}
    </article>`;
}

/* ---------- deudas de clientes ---------- */

function tarjetaDeudas(deudas, propias) {
  if (!deudas) return '';
  const total = deudas.reduce((a, x) => a + Number(x.saldo), 0);
  const cuerpo = deudas.length
    ? `<ul class="lista-panel">
        ${deudas
          .map(
            (x) => `
          <li class="lista-panel__item">
            <div>
              <strong>${escapar(x.cliente)}</strong>
              <small class="suave bloque">${x.pedidos} ${x.pedidos === 1 ? 'pedido' : 'pedidos'} · desde ${fechaCorta(x.desde)}${x.telefono ? ` · ${escapar(x.telefono)}` : ''}</small>
            </div>
            <strong class="lista-panel__monto">${bs(x.saldo)}</strong>
          </li>`,
          )
          .join('')}
      </ul>`
    : vacio(propias ? 'Sus clientes no tienen saldos pendientes.' : 'Ningún cliente tiene saldo pendiente en pedidos.');
  return `
    <article class="tarjeta aparece" style="--i:8">
      <header class="tarjeta__cab">
        <div>
          <h2 class="tarjeta__titulo">${propias ? 'Saldos de mis clientes' : 'Deudas de clientes'}</h2>
          <p class="tarjeta__sub">Saldo pendiente en pedidos · mayores ${deudas.length} <strong>${bs(total)}</strong></p>
        </div>
        <a class="enlace" href="#/pedidos">Ver pedidos ${icono('flecha', 'ico ico--xs')}</a>
      </header>
      ${cuerpo}
    </article>`;
}

/* ---------- demanda proyectada ---------- */

function tarjetaDemanda(d) {
  const filas = d.demandaProyectada;
  const semana = filas[0]?.periodoInicio;
  const cuerpo = filas.length
    ? `<div class="tabla-env">
        <table class="tabla">
          <thead>
            <tr>
              <th scope="col">Producto</th>
              <th scope="col" class="num">Demanda estimada</th>
              <th scope="col" class="num">Rango probable</th>
              <th scope="col" class="num">Stock actual</th>
              <th scope="col">Situación</th>
            </tr>
          </thead>
          <tbody>
            ${filas
              .map((f) => {
                const falta = Number(f.cantidadProyectada) - Number(f.stockActual);
                return `
                <tr>
                  <th scope="row">${escapar(f.nombre)}</th>
                  <td class="num"><strong>${cantidad(f.cantidadProyectada)}</strong> ${escapar(f.unidad)}</td>
                  <td class="num suave">${f.limiteInferior != null ? `${cantidad(f.limiteInferior)} – ${cantidad(f.limiteSuperior)}` : '—'}</td>
                  <td class="num">${cantidad(f.stockActual)}</td>
                  <td>${
                    falta > 0
                      ? `<span class="estado estado--falta">Comprar ${cantidad(Math.ceil(falta))} ${escapar(f.unidad)}</span>`
                      : '<span class="estado estado--ok">Stock suficiente</span>'
                  }</td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      <p class="nota-pie">Las proyecciones son estimaciones de apoyo para planificar compras, no valores definitivos.</p>`
    : vacio('Aún no hay proyecciones. Se generan cuando un producto reúne al menos 26 semanas de ventas y hay un modelo activo.');

  return `
    <article class="tarjeta tarjeta--ancha aparece" style="--i:6">
      <header class="tarjeta__cab">
        <div>
          <h2 class="tarjeta__titulo">Demanda proyectada de la próxima semana</h2>
          <p class="tarjeta__sub">${semana ? `Semana del ${fechaCorta(semana)} · productos de mayor rotación` : 'Productos de mayor rotación'}</p>
        </div>
        <a class="enlace" href="#/proyecciones">Ver proyecciones ${icono('flecha', 'ico ico--xs')}</a>
      </header>
      ${cuerpo}
    </article>`;
}

/* ---------- utilidades de vista ---------- */

function vacio(texto) {
  return `<div class="vacio"><p>${texto}</p></div>`;
}

function estadoError() {
  return `
    <div class="tarjeta vacio vacio--error">
      <p><strong>No se pudo cargar el panel.</strong> Verifique la conexión con el servidor.</p>
      <button class="boton boton--sec" id="reintentar" type="button">Reintentar</button>
    </div>`;
}

function contar(el) {
  const fin = Number(el.dataset.contar) || 0;
  const fmt = el.dataset.formato === 'n' ? cantidad : bs;
  if (sinMovimiento || fin === 0) {
    el.textContent = fmt(fin);
    return;
  }
  const dur = 900;
  const t0 = performance.now();
  const paso = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - k, 4);
    el.textContent = fmt(el.dataset.formato === 'n' ? Math.round(fin * e) : fin * e);
    if (k < 1) requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
}
