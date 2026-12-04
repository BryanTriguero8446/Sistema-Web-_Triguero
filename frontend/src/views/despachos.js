// Despachos: programar y cerrar las entregas de los pedidos validados.
// Estados: PROGRAMADO → EN_RUTA → ENTREGADO (o CANCELADO). Un pedido tiene a lo
// sumo un despacho activo; si se cancela, vuelve a la lista "por programar".
import { api } from '../api/http.js';
import { notificar } from '../ui/notificacion.js';
import { icono } from '../ui/iconos.js';
import { bs, cantidad, fechaCorta, escapar } from '../ui/formato.js';
import { abrirModal, ErrorFormulario, hoyIso } from '../ui/modal.js';

const ESTADOS = { PROGRAMADO: 'Programado', EN_RUTA: 'En ruta', ENTREGADO: 'Entregado', CANCELADO: 'Cancelado' };
const CLASE = { PROGRAMADO: 'estado--pendiente', EN_RUTA: 'estado--ruta', ENTREGADO: 'estado--aceptada', CANCELADO: 'estado--vencida' };
const filtro = { estado: 'PENDIENTES', q: '' };

const fechaHora = (iso) =>
  iso
    ? new Intl.DateTimeFormat('es-BO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).replace('.', '')
    : '';

// Administrador y asesor programan; el despachador (almacén) solo registra la salida y la entrega.
let programa = false;

export function vistaDespachos(area, _modulo, usuario) {
  programa = ['ADMINISTRADOR', 'ASESOR'].includes(usuario?.rol);
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Despachos</h1>
          <p class="modulo__sub">${programa ? 'Programe la entrega de los pedidos validados y registre su salida y entrega.' : 'Entregas programadas: registre la salida a ruta y la entrega al cliente. Toque un despacho para ver la carga.'}</p>
        </div>
      </header>
      <section class="tarjeta aparece" style="--i:1" id="dp-por">
        <div class="es-cargando"><span class="hueso hueso--sm"></span><span class="hueso"></span></div>
      </section>
      <section class="tarjeta aparece" style="--i:2">
        <div class="filtros">
          <input type="search" class="filtros__buscar" id="dp-q" placeholder="Buscar por pedido, cliente o destino…" aria-label="Buscar despacho" />
          <div class="chips" role="group" aria-label="Filtrar por estado">
            ${[['PENDIENTES', 'Pendientes'], ['PROGRAMADO', 'Programados'], ['EN_RUTA', 'En ruta'], ['ENTREGADO', 'Entregados'], ['CANCELADO', 'Cancelados'], ['', 'Todos']]
              .map(([v, t]) => `<button type="button" class="chip ${filtro.estado === v ? 'es-activo' : ''}" data-estado="${v}" aria-pressed="${filtro.estado === v}">${t}</button>`)
              .join('')}
          </div>
        </div>
        <div id="dp-tabla"></div>
      </section>
      <div id="dp-capa"></div>
    </section>`;

  let t;
  area.querySelector('#dp-q').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => {
      filtro.q = e.target.value;
      cargarDespachos(area);
    }, 250);
  });
  area.querySelectorAll('[data-estado]').forEach((b) =>
    b.addEventListener('click', () => {
      filtro.estado = b.dataset.estado;
      area.querySelectorAll('[data-estado]').forEach((x) => {
        x.classList.toggle('es-activo', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      cargarDespachos(area);
    }),
  );
  recargar(area);
}

function recargar(area) {
  cargarPorDespachar(area);
  cargarDespachos(area);
}

/* ---------- pedidos validados sin despacho ---------- */

async function cargarPorDespachar(area) {
  const cont = area.querySelector('#dp-por');
  let lista;
  try {
    lista = await api.get('/despachos/por-despachar');
  } catch (e) {
    cont.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  cont.innerHTML = `
    <header class="tarjeta__cab">
      <div>
        <h2 class="tarjeta__titulo">Pedidos por programar</h2>
        <p class="tarjeta__sub">${lista.length ? `${lista.length} ${lista.length === 1 ? 'pedido validado espera' : 'pedidos validados esperan'} fecha de entrega` : 'Todos los pedidos validados tienen despacho'}</p>
      </div>
      ${lista.length ? `<span class="insignia insignia--alerta">${lista.length}</span>` : ''}
    </header>
    ${
      lista.length
        ? `<ul class="por-despachar">
            ${lista
              .map(
                (p) => `
              <li class="por-despachar__item">
                <div>
                  <strong>${escapar(p.cliente)}</strong>
                  <small class="suave bloque"><span class="mono">${escapar(p.nroPedido)}</span>${programa ? ` · ${bs(p.total)}${Number(p.saldo) > 0 ? ` · <span class="texto-peligro">saldo ${bs(p.saldo)}</span>` : ' · pagado'}` : ''}</small>
                  <small class="suave bloque">${p.destinoHabitual ? `Destino habitual: ${escapar(p.destinoHabitual)}` : 'Sin destino habitual'}${p.fechaValidacion ? ` · validado ${fechaCorta(p.fechaValidacion)}` : ''}</small>
                </div>
                ${programa ? `<button type="button" class="boton boton--sm" data-programar="${p.idPedido}">${icono('pedido', 'ico ico--xs')} Programar</button>` : '<span class="etiqueta">Lo programa el asesor</span>'}
              </li>`,
              )
              .join('')}
          </ul>`
        : ''
    }`;
  cont.querySelectorAll('[data-programar]').forEach((b) =>
    b.addEventListener('click', () => programar(area, lista.find((p) => String(p.idPedido) === b.dataset.programar))),
  );
}

function camposDespacho(d) {
  return `
    <div class="rejilla-transporte">
      <label>Fecha de entrega *<input type="date" name="fechaProgramada" min="${hoyIso()}" value="${d.fecha}" required /></label>
      <label>Vehículo<input name="vehiculo" maxlength="50" placeholder="Ej. Camión 2 · 2345-ABC" value="${escapar(d.vehiculo || '')}" /></label>
      <label class="rejilla-pago__ancho">Destino *<input name="destino" maxlength="150" value="${escapar(d.destino || '')}" placeholder="Dirección o localidad de entrega" /></label>
      <label class="rejilla-pago__ancho">Observación<input name="observacion" maxlength="200" value="${escapar(d.observacion || '')}" placeholder="Ej. llamar antes de llegar" /></label>
    </div>`;
}

function validar(d) {
  if (!d.fechaProgramada) throw new ErrorFormulario('Indique la fecha de entrega.');
  if (d.fechaProgramada < hoyIso()) throw new ErrorFormulario('La fecha de entrega no puede ser anterior a hoy.');
  if (!d.destino.trim()) throw new ErrorFormulario('Indique el destino de la entrega.');
}

function programar(area, p) {
  abrirModal(area.querySelector('#dp-capa'), {
    titulo: `Programar despacho · ${p.nroPedido}`,
    boton: 'Programar',
    cuerpo: `
      <p class="nota-campo"><strong>${escapar(p.cliente)}</strong> · total ${bs(p.total)}${Number(p.saldo) > 0 ? ` · <span class="texto-peligro">saldo pendiente ${bs(p.saldo)}</span>` : ''}</p>
      ${camposDespacho({ fecha: hoyIso(1), destino: p.destinoHabitual })}`,
    enviar: async (d) => {
      validar(d);
      await api.post('/despachos', { idPedido: p.idPedido, ...d });
      notificar(`Despacho del pedido ${p.nroPedido} programado para el ${fechaCorta(d.fechaProgramada)}`);
      recargar(area);
    },
  });
}

function reprogramar(area, x) {
  abrirModal(area.querySelector('#dp-capa'), {
    titulo: `Reprogramar · ${x.nroPedido}`,
    boton: 'Guardar cambios',
    cuerpo: camposDespacho({ fecha: x.fechaProgramada < hoyIso() ? hoyIso() : x.fechaProgramada, destino: x.destino, vehiculo: x.vehiculo, observacion: x.observacion }),
    enviar: async (d) => {
      validar(d);
      await api.put(`/despachos/${x.id}`, d);
      notificar('Despacho reprogramado');
      recargar(area);
    },
  });
}

/* ---------- despachos ---------- */

async function cargarDespachos(area) {
  const cont = area.querySelector('#dp-tabla');
  cont.innerHTML = '<div class="es-cargando" style="padding:1rem 0"><span class="hueso"></span><span class="hueso"></span></div>';
  const qs = new URLSearchParams();
  if (filtro.estado) qs.set('estado', filtro.estado);
  if (filtro.q.trim()) qs.set('q', filtro.q.trim());
  let lista;
  try {
    lista = await api.get(`/despachos?${qs}`);
  } catch (e) {
    cont.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  if (!lista.length) {
    cont.innerHTML = `<div class="vacio"><p>${filtro.estado === 'PENDIENTES' && !filtro.q ? 'No hay entregas pendientes.' : 'No hay despachos con esos filtros.'}</p></div>`;
    return;
  }
  cont.innerHTML = `
    <div class="tabla-env">
      <table class="tabla tabla--clic">
        <thead><tr>
          <th scope="col">Entrega</th><th scope="col">Pedido y cliente</th><th scope="col">Destino</th>
          <th scope="col">Estado</th>${programa ? '<th scope="col" class="num">Saldo</th>' : ''}<th scope="col"><span class="sr">Acciones</span></th>
        </tr></thead>
        <tbody>
          ${lista
            .map(
              (x) => `
            <tr class="${x.atrasado ? 'fila-atrasada' : ''}" data-ver="${x.id}" tabindex="0" aria-label="Ver detalle del despacho ${escapar(x.nroPedido)}">
              <th scope="row">${fechaCorta(x.fechaProgramada)}${x.atrasado ? '<small class="texto-peligro bloque">Atrasado</small>' : ''}${x.fechaEntrega ? `<small class="suave bloque">entregado ${fechaHora(x.fechaEntrega)}</small>` : ''}</th>
              <td><span class="mono">${escapar(x.nroPedido)}</span><small class="bloque">${escapar(x.cliente)}${x.telefono ? ` · ${escapar(x.telefono)}` : ''}</small></td>
              <td>${escapar(x.destino)}${x.vehiculo || x.observacion ? `<small class="suave bloque">${[x.vehiculo, x.observacion].filter(Boolean).map(escapar).join(' · ')}</small>` : ''}</td>
              <td><span class="estado ${CLASE[x.estado]}">${ESTADOS[x.estado]}</span>${x.responsable ? `<small class="suave bloque">${escapar(x.responsable)}</small>` : ''}</td>
              ${programa ? `<td class="num ${Number(x.saldoPedido) > 0 ? 'texto-peligro' : 'suave'}">${Number(x.saldoPedido) > 0 ? bs(x.saldoPedido) : 'Pagado'}</td>` : ''}
              <td class="acciones"><div class="acciones__grupo">${acciones(x)}</div></td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
  cont.querySelectorAll('[data-accion]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      accion(area, lista.find((x) => String(x.id) === b.dataset.id), b.dataset.accion, b);
    }),
  );
  cont.querySelectorAll('[data-ver]').forEach((tr) => {
    tr.addEventListener('click', () => verDetalle(area, tr.dataset.ver));
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target === tr) verDetalle(area, tr.dataset.ver);
    });
  });
}

/* ---------- detalle: cantidades a despachar y datos del cliente (sin precios) ---------- */

async function verDetalle(area, id) {
  const zona = area.querySelector('#dp-capa');
  let d;
  try {
    d = await api.get(`/despachos/${id}`);
  } catch (e) {
    notificar(e.message, 'error');
    return;
  }
  const c = d.cliente;
  const dato = (etq, valor) => (valor ? `<div class="ficha__fila"><dt>${etq}</dt><dd>${escapar(valor)}</dd></div>` : '');
  zona.innerHTML = `
    <div class="cortina" data-cerrar></div>
    <aside class="cajon" role="dialog" aria-modal="true" aria-labelledby="dp-titulo">
      <header class="cajon__cab">
        <div>
          <p class="suave mono">${escapar(d.nroPedido)}${d.tipoPedido === 'VIGUETAS' ? ' · Viguetas' : ''}</p>
          <h2 id="dp-titulo">Despacho del ${fechaCorta(d.fechaProgramada)}</h2>
          <p class="suave">${escapar(d.destino)}${d.vehiculo ? ` · ${escapar(d.vehiculo)}` : ''}</p>
        </div>
        <button type="button" class="icono-boton" data-cerrar aria-label="Cerrar">×</button>
      </header>
      <div class="cajon__cuerpo">
        <div class="cajon__estado">
          <span class="estado ${CLASE[d.estado]}">${ESTADOS[d.estado]}</span>
          ${d.atrasado ? '<span class="texto-peligro">Atrasado</span>' : ''}
          ${d.fechaEntrega ? `<span class="suave">Entregado ${fechaHora(d.fechaEntrega)}</span>` : ''}
        </div>

        <section>
          <h3 class="cajon__sub">Cliente</h3>
          <dl class="ficha">
            ${dato('Nombre', c.nombre)}
            ${dato('CI / NIT', c.ciNit)}
            ${dato('Teléfono', c.telefono)}
            ${dato('Dirección', c.direccion)}
            ${dato('Entregar en', d.destino)}
            ${dato('Observación', d.observacion)}
          </dl>
        </section>

        <section>
          <h3 class="cajon__sub">Material a despachar <span class="suave">· ${d.items.length} ${d.items.length === 1 ? 'ítem' : 'ítems'}</span></h3>
          ${
            d.items.length
              ? `<ul class="carga">
                  ${d.items
                    .map(
                      (i) => `
                    <li class="carga__item">
                      <div>
                        <strong>${escapar(i.descripcion)}</strong>
                        <small class="suave bloque">${[i.codigo, i.detalle].filter(Boolean).map(escapar).join(' · ')}</small>
                      </div>
                      <span class="carga__cant">${cantidad(i.cantidad)} <small>${escapar(i.unidad || '')}</small></span>
                    </li>`,
                    )
                    .join('')}
                </ul>`
              : '<div class="vacio"><p>El pedido no tiene ítems registrados.</p></div>'
          }
        </section>
      </div>
      <footer class="cajon__pie">
        <button type="button" class="boton boton--sec" id="dp-imprimir">Imprimir hoja de carga</button>
        <button type="button" class="boton" data-cerrar>Cerrar</button>
      </footer>
    </aside>`;
  const cerrar = () => {
    zona.innerHTML = '';
    document.removeEventListener('keydown', esc);
  };
  const esc = (e) => {
    if (e.key === 'Escape') cerrar();
  };
  document.addEventListener('keydown', esc);
  zona.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrar));
  zona.querySelector('#dp-imprimir').addEventListener('click', () => imprimirHoja(d));
  zona.querySelector('.cajon [data-cerrar]').focus();
}

function acciones(x) {
  const btn = (accion, texto, clase = 'boton--sec') =>
    `<button type="button" class="boton ${clase} boton--sm" data-id="${x.id}" data-accion="${accion}">${texto}</button>`;
  const gestion = (b) => (programa ? b : '');
  if (x.estado === 'PROGRAMADO')
    return btn('EN_RUTA', 'Salió a ruta', '') + gestion(btn('EDITAR', 'Reprogramar') + btn('CANCELADO', 'Cancelar', 'boton--peligro-sec'));
  if (x.estado === 'EN_RUTA') return btn('ENTREGADO', 'Marcar entregado', '') + gestion(btn('CANCELADO', 'Cancelar', 'boton--peligro-sec'));
  return '';
}

async function accion(area, x, que, boton) {
  if (que === 'EDITAR') return reprogramar(area, x);
  const textos = {
    EN_RUTA: null,
    ENTREGADO: `¿Confirma que el pedido ${x.nroPedido} fue entregado a ${x.cliente}?`,
    CANCELADO: `¿Cancelar el despacho del pedido ${x.nroPedido}? El pedido volverá a la lista por programar.`,
  };
  if (textos[que] && !window.confirm(textos[que])) return;
  boton.disabled = true;
  try {
    await api.patch(`/despachos/${x.id}/estado`, { estado: que });
    notificar({ EN_RUTA: `Pedido ${x.nroPedido} en ruta`, ENTREGADO: `Pedido ${x.nroPedido} entregado`, CANCELADO: 'Despacho cancelado' }[que]);
    recargar(area);
  } catch (e) {
    notificar(e.message, 'error');
    boton.disabled = false;
  }
}

/* ---------- hoja de carga imprimible ---------- */

// Se arma una hoja aparte en <body> y se imprime solo esa: el panel lateral es
// fijo y con desplazamiento, y el navegador lo recorta o lo deja en blanco.
function imprimirHoja(d) {
  const c = d.cliente;
  document.querySelector('#hoja-carga')?.remove();
  const hoja = document.createElement('section');
  hoja.id = 'hoja-carga';
  const fila = (etq, v) => (v ? `<tr><th>${etq}</th><td>${escapar(v)}</td></tr>` : '');
  hoja.innerHTML = `
    <header class="hoja__cab">
      <div>
        <p class="hoja__empresa">Distribuidora Triguero</p>
        <h1>Hoja de carga</h1>
      </div>
      <div class="hoja__nro">
        <strong>${escapar(d.nroPedido)}</strong>
        <span>Entrega: ${fechaCorta(d.fechaProgramada)} ${d.fechaProgramada.slice(0, 4)}</span>
        <span>Estado: ${ESTADOS[d.estado]}</span>
      </div>
    </header>
    <table class="hoja__datos">
      ${fila('Cliente', c.nombre)}${fila('CI / NIT', c.ciNit)}${fila('Teléfono', c.telefono)}
      ${fila('Dirección', c.direccion)}${fila('Entregar en', d.destino)}${fila('Vehículo', d.vehiculo)}${fila('Observación', d.observacion)}
    </table>
    <table class="hoja__items">
      <thead><tr><th>#</th><th>Material</th><th>Detalle</th><th class="num">Cantidad</th><th>Unidad</th><th class="chk">Cargado</th></tr></thead>
      <tbody>
        ${d.items
          .map(
            (i, n) => `<tr><td>${n + 1}</td><td>${escapar(i.descripcion)}${i.codigo ? `<small>${escapar(i.codigo)}</small>` : ''}</td>
              <td>${escapar(i.detalle || '')}</td><td class="num"><strong>${cantidad(i.cantidad)}</strong></td><td>${escapar(i.unidad || '')}</td><td class="chk">☐</td></tr>`,
          )
          .join('')}
      </tbody>
    </table>
    <div class="hoja__firmas">
      <div><span></span>Despachado por</div>
      <div><span></span>Recibido conforme (nombre y CI)</div>
    </div>
    <p class="hoja__pie">Impreso el ${new Intl.DateTimeFormat('es-BO', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date())}</p>`;
  document.body.append(hoja);
  const limpiar = () => {
    hoja.remove();
    window.removeEventListener('afterprint', limpiar);
  };
  window.addEventListener('afterprint', limpiar);
  window.print();
}
