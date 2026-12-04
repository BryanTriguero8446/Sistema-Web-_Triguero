// Kardex (consulta): movimientos de un producto en un rango de fechas con
// saldo inicial, entradas, salidas y saldo final valorado al costo promedio (CPP).
import { api } from '../api/http.js';
import { crearBuscador } from '../ui/buscador.js';
import { bs, cantidad, fechaCorta, escapar } from '../ui/formato.js';
import { hoyIso } from '../ui/modal.js';
import { navegacion } from './navegacionCotizador.js';
import { textoSeguroCsv } from '../ui/comun.js';

const ORIGEN = {
  COMPRA: 'Compra',
  VENTA: 'Venta',
  AJUSTE: 'Ajuste',
  INICIAL: 'Inventario inicial',
  DEVOLUCION: 'Devolución',
  ANULACION: 'Anulación',
};
const estado = { producto: null, desde: hoyIso(-30), hasta: hoyIso() };

const fechaHora = (iso) =>
  new Intl.DateTimeFormat('es-BO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    .format(new Date(iso))
    .replace('.', '');

export function vistaKardex(area) {
  if (navegacion.kardexProducto) {
    estado.producto = navegacion.kardexProducto;
    navegacion.kardexProducto = null;
  }
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Kardex</h1>
          <p class="modulo__sub">Movimientos de inventario por producto, valorados al costo promedio ponderado.</p>
        </div>
      </header>
      <section class="tarjeta aparece" style="--i:1">
        <form class="filtros filtros--kardex" id="kx-form" novalidate>
          <div class="filtros__buscar filtros__buscar--ancho">
            <span class="etq-campo" id="kx-etq">Producto</span>
            <div id="kx-buscar"></div>
          </div>
          <label class="etq-campo">Desde<input type="date" name="desde" value="${estado.desde}" max="${hoyIso()}" /></label>
          <label class="etq-campo">Hasta<input type="date" name="hasta" value="${estado.hasta}" max="${hoyIso()}" /></label>
          <div class="chips" role="group" aria-label="Rango rápido">
            ${[[7, '7 días'], [30, '30 días'], [90, '3 meses']].map(([d, t]) => `<button type="button" class="chip" data-rango="${d}">${t}</button>`).join('')}
          </div>
          <button type="submit" class="boton">Consultar</button>
        </form>
        <p class="error" id="kx-error" role="alert" hidden></p>
      </section>
      <div id="kx-resultado"></div>
    </section>`;

  const form = area.querySelector('#kx-form');
  crearBuscador(area.querySelector('#kx-buscar'), {
    placeholder: 'Buscar producto por nombre o código…',
    etiqueta: 'Producto',
    buscar: (q) => api.get(`/productos?q=${encodeURIComponent(q)}&limite=12`),
    render: (p) => `
      <div class="opcion">
        <div class="opcion__texto">
          <strong>${escapar(p.nombre)}</strong>
          <small>${escapar(p.codigo)}${p.marca ? ` · ${escapar(p.marca)}` : ''}</small>
        </div>
        <div class="opcion__der"><span class="suave">Stock ${cantidad(p.stockActual)} ${escapar(p.unidad)}</span></div>
      </div>`,
    alElegir: (p) => {
      estado.producto = { id: p.id, nombre: p.nombre, codigo: p.codigo };
      area.querySelector('#kx-buscar input').value = `${p.codigo} · ${p.nombre}`;
      consultar(area);
    },
  });
  if (estado.producto) area.querySelector('#kx-buscar input').value = `${estado.producto.codigo} · ${estado.producto.nombre}`;

  area.querySelectorAll('[data-rango]').forEach((b) =>
    b.addEventListener('click', () => {
      form.desde.value = hoyIso(-Number(b.dataset.rango));
      form.hasta.value = hoyIso();
      consultar(area);
    }),
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    consultar(area);
  });

  if (estado.producto) consultar(area);
  else area.querySelector('#kx-resultado').innerHTML = `
    <div class="tarjeta vacio aparece" style="--i:2"><p>Busque un producto para ver su Kardex.</p></div>`;
}

async function consultar(area) {
  const form = area.querySelector('#kx-form');
  const err = area.querySelector('#kx-error');
  const res = area.querySelector('#kx-resultado');
  err.hidden = true;
  const fallo = (m) => {
    err.textContent = m;
    err.hidden = false;
  };
  if (!estado.producto) return fallo('Seleccione un producto.');
  if (!form.desde.value || !form.hasta.value) return fallo('Indique el rango de fechas.');
  if (form.desde.value > form.hasta.value) return fallo('La fecha inicial no puede ser posterior a la final.');
  estado.desde = form.desde.value;
  estado.hasta = form.hasta.value;
  res.innerHTML = '<div class="tarjeta es-cargando"><span class="hueso"></span><span class="hueso"></span><span class="hueso"></span></div>';
  let k;
  try {
    k = await api.get(`/productos/${estado.producto.id}/kardex?desde=${estado.desde}&hasta=${estado.hasta}`);
  } catch (e) {
    res.innerHTML = '';
    return fallo(e.message);
  }
  pintar(res, k);
}

function pintar(res, k) {
  const p = k.producto;
  const u = escapar(p.unidad);
  const kpi = (etq, valor, nota, i) => `
    <article class="tarjeta kpi aparece" style="--i:${i}">
      <p class="kpi__etq">${etq}</p>
      <p class="kpi__valor">${valor}</p>
      <span class="kpi__nota">${nota}</span>
    </article>`;
  res.innerHTML = `
    <div class="kardex-cab aparece" style="--i:2">
      <div>
        <h2 class="kardex-cab__titulo">${escapar(p.nombre)}</h2>
        <p class="suave">${escapar(p.codigo)} · ${escapar(p.categoria)}${p.marca ? ` · ${escapar(p.marca)}` : ''} · Stock mínimo ${cantidad(p.stockMinimo)} ${u}</p>
      </div>
      <button type="button" class="boton boton--sec boton--sm" id="kx-csv">Exportar CSV</button>
    </div>
    <div class="kpis">
      ${kpi('Saldo inicial', `${cantidad(k.saldoInicial)} <small>${u}</small>`, bs(k.valorInicial), 0)}
      ${kpi('Entradas', `<span class="texto-ok">+${cantidad(k.entradas)}</span> <small>${u}</small>`, 'Compras, ajustes e inventario inicial', 1)}
      ${kpi('Salidas', `<span class="texto-peligro">−${cantidad(k.salidas)}</span> <small>${u}</small>`, 'Ventas y ajustes', 2)}
      ${kpi('Saldo final', `${cantidad(k.saldoFinal)} <small>${u}</small>`, `${bs(k.valorFinal)} · CPP ${bs(p.costoPromedio)}`, 3)}
    </div>
    <section class="tarjeta aparece" style="--i:4">
      ${
        k.movimientos.length
          ? `<div class="tabla-env">
          <table class="tabla tabla--kardex">
            <thead>
              <tr>
                <th scope="col" rowspan="2">Fecha</th><th scope="col" rowspan="2">Documento</th>
                <th scope="colgroup" colspan="2" class="num grupo-col">Entrada</th>
                <th scope="colgroup" colspan="2" class="num grupo-col">Salida</th>
                <th scope="colgroup" colspan="3" class="num grupo-col">Saldo</th>
                <th scope="col" rowspan="2">Usuario</th>
              </tr>
              <tr>
                <th scope="col" class="num">Cant.</th><th scope="col" class="num">Costo u.</th>
                <th scope="col" class="num">Cant.</th><th scope="col" class="num">Costo u.</th>
                <th scope="col" class="num">Cant.</th><th scope="col" class="num">CPP</th><th scope="col" class="num">Valorado</th>
              </tr>
            </thead>
            <tbody>
              <tr class="fila-saldo">
                <th scope="row" colspan="6">Saldo al ${fechaCorta(k.desde)} ${k.desde.slice(0, 4)}</th>
                <td class="num">${cantidad(k.saldoInicial)}</td><td></td><td class="num">${bs(k.valorInicial)}</td><td></td>
              </tr>
              ${k.movimientos
                .map((m) => {
                  const ent = m.tipo === 'ENTRADA';
                  return `
                <tr>
                  <td class="suave">${fechaHora(m.fecha)}</td>
                  <td>${escapar(m.documento || ORIGEN[m.origen] || m.origen)}${m.motivo ? `<small class="suave bloque">${escapar(m.motivo)}</small>` : ''}</td>
                  <td class="num texto-ok">${ent ? cantidad(m.cantidad) : ''}</td>
                  <td class="num">${ent ? bs(m.costoUnitario) : ''}</td>
                  <td class="num texto-peligro">${ent ? '' : cantidad(m.cantidad)}</td>
                  <td class="num">${ent ? '' : bs(m.costoUnitario)}</td>
                  <td class="num"><strong>${cantidad(m.saldoCantidad)}</strong></td>
                  <td class="num">${bs(m.costoPromedio)}</td>
                  <td class="num">${bs(m.saldoValorado)}</td>
                  <td class="suave">${escapar(m.usuario)}</td>
                </tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>`
          : '<div class="vacio"><p>El producto no tuvo movimientos en este rango de fechas.</p></div>'
      }
    </section>`;
  res.querySelector('#kx-csv').addEventListener('click', () => exportar(k));
}

function exportar(k) {
  const celda = (v) => `"${textoSeguroCsv(v).replace(/"/g, '""')}"`;
  const filas = [
    ['Fecha', 'Documento', 'Tipo', 'Cantidad', 'Costo unitario', 'Saldo cantidad', 'CPP', 'Saldo valorado', 'Usuario'],
    ...k.movimientos.map((m) => [m.fecha, m.documento || m.origen, m.tipo, m.cantidad, m.costoUnitario, m.saldoCantidad, m.costoPromedio, m.saldoValorado, m.usuario]),
  ];
  const blob = new Blob(['﻿' + filas.map((f) => f.map(celda).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kardex_${k.producto.codigo}_${k.desde}_${k.hasta}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
