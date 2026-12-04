// Pedidos y cobros: solicitudes de pedido con adelantos y pagos parciales.
//  - VENDEDOR: consulta solo sus pedidos (sin cobrar ni validar).
//  - ADMINISTRADOR / ASESOR: validan, anulan y registran adelantos y pagos;
//    el saldo se actualiza al instante.
import { api } from '../api/http.js';
import { notificar } from '../ui/notificacion.js';
import { icono } from '../ui/iconos.js';
import { bs, escapar } from '../ui/formato.js';
import { navegacion } from './navegacionCotizador.js';

const ESTADOS = { SOLICITADO: 'Solicitado', VALIDADO: 'Validado', ANULADO: 'Anulado' };
const PAGO = { PENDIENTE: 'Sin pagos', PARCIAL: 'Pago parcial', PAGADO: 'Pagado' };
const METODOS = { EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia', QR: 'QR' };
const filtro = { estado: '', q: '', pagina: 0 };
const TAM = 15;

const fechaHora = (iso) =>
  iso
    ? new Intl.DateTimeFormat('es-BO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
        .format(new Date(iso))
        .replace('.', '')
    : '—';
const num = (v) => {
  const n = Number(String(v ?? '').trim().replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

let gestiona = false;

export function vistaPedidos(area, _modulo, usuario) {
  gestiona = ['ADMINISTRADOR', 'ASESOR'].includes(usuario?.rol);
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">${gestiona ? 'Pedidos y cobros' : 'Mis pedidos'}</h1>
          <p class="modulo__sub">${
            gestiona
              ? 'Valide las solicitudes de pedido y registre adelantos y pagos; el saldo se actualiza al instante.'
              : 'Solicitudes de pedido generadas desde sus cotizaciones. La validación y los cobros los realiza el asesor comercial.'
          }</p>
        </div>
      </header>
      <section class="tarjeta aparece" style="--i:1">
        <div class="filtros">
          <input type="search" class="filtros__buscar" id="ped-q" placeholder="Buscar por pedido, cotización o cliente…" value="${escapar(filtro.q)}" aria-label="Buscar pedido" />
          <div class="chips" role="group" aria-label="Filtrar">
            ${[['', 'Todos'], ['SOLICITADO', 'Por validar'], ['VALIDADO', 'Validados'], ['CON_SALDO', 'Con saldo'], ['ANULADO', 'Anulados']]
              .map(([v, t]) => `<button type="button" class="chip ${filtro.estado === v ? 'es-activo' : ''}" data-estado="${v}" aria-pressed="${filtro.estado === v}">${t}</button>`)
              .join('')}
          </div>
        </div>
        <div id="ped-tabla"></div>
      </section>
      <div id="ped-detalle"></div>
    </section>`;

  let t;
  area.querySelector('#ped-q').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => {
      filtro.q = e.target.value;
      filtro.pagina = 0;
      cargar(area);
    }, 250);
  });
  area.querySelectorAll('[data-estado]').forEach((b) =>
    b.addEventListener('click', () => {
      filtro.estado = b.dataset.estado;
      filtro.pagina = 0;
      area.querySelectorAll('[data-estado]').forEach((x) => {
        x.classList.toggle('es-activo', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      cargar(area);
    }),
  );
  cargar(area);
  if (navegacion.pedidoAbrir) {
    const id = navegacion.pedidoAbrir;
    navegacion.pedidoAbrir = null;
    abrir(area, id);
  }
}

async function cargar(area) {
  const cont = area.querySelector('#ped-tabla');
  cont.innerHTML = '<div class="es-cargando" style="padding:1rem 0"><span class="hueso"></span><span class="hueso"></span></div>';
  const qs = new URLSearchParams({ pagina: filtro.pagina, tamanio: TAM });
  if (filtro.estado) qs.set('estado', filtro.estado);
  if (filtro.q.trim()) qs.set('q', filtro.q.trim());
  let r;
  try {
    r = await api.get(`/pedidos?${qs}`);
  } catch (e) {
    cont.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  if (!r.contenido.length) {
    cont.innerHTML = `<div class="vacio"><p>${
      filtro.estado || filtro.q ? 'No hay pedidos con esos filtros.' : 'Todavía no hay pedidos. Se solicitan desde una cotización vigente en el Cotizador.'
    }</p></div>`;
    return;
  }
  const paginas = Math.ceil(r.total / TAM);
  cont.innerHTML = `
    <div class="tabla-env">
      <table class="tabla tabla--clic">
        <thead>
          <tr>
            <th scope="col">Pedido</th><th scope="col">Fecha</th><th scope="col">Cliente</th>
            ${gestiona ? '<th scope="col">Vendedor</th>' : ''}
            <th scope="col" class="num">Total</th><th scope="col" class="num">Pagado</th><th scope="col" class="num">Saldo</th>
            <th scope="col">Estado</th><th scope="col">Cobro</th>
          </tr>
        </thead>
        <tbody>
          ${r.contenido
            .map(
              (p) => `
            <tr data-id="${p.id}" tabindex="0" aria-label="Ver pedido ${p.nroPedido}">
              <th scope="row"><span class="mono">${escapar(p.nroPedido)}</span><small class="suave bloque">${escapar(p.nroCotizacion)}</small></th>
              <td class="suave">${fechaHora(p.fechaSolicitud)}</td>
              <td>${escapar(p.cliente)}</td>
              ${gestiona ? `<td class="suave">${escapar(p.vendedor)}</td>` : ''}
              <td class="num"><strong>${bs(p.total)}</strong></td>
              <td class="num">${bs(p.totalPagado)}</td>
              <td class="num ${Number(p.saldo) > 0 && p.estado !== 'ANULADO' ? 'saldo-pendiente' : ''}">${bs(p.saldo)}</td>
              <td><span class="estado estado--ped-${p.estado.toLowerCase()}">${ESTADOS[p.estado]}</span></td>
              <td><span class="estado estado--pago-${p.estadoPago.toLowerCase()}">${PAGO[p.estadoPago]}</span></td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>
    <footer class="paginacion">
      <span class="suave">${r.total} ${r.total === 1 ? 'pedido' : 'pedidos'}</span>
      ${
        paginas > 1
          ? `<div class="paginacion__botones">
              <button type="button" class="boton boton--sec boton--sm" id="pp-ant" ${filtro.pagina === 0 ? 'disabled' : ''}>Anterior</button>
              <span>${filtro.pagina + 1} / ${paginas}</span>
              <button type="button" class="boton boton--sec boton--sm" id="pp-sig" ${filtro.pagina + 1 >= paginas ? 'disabled' : ''}>Siguiente</button>
            </div>`
          : ''
      }
    </footer>`;
  cont.querySelector('#pp-ant')?.addEventListener('click', () => {
    filtro.pagina--;
    cargar(area);
  });
  cont.querySelector('#pp-sig')?.addEventListener('click', () => {
    filtro.pagina++;
    cargar(area);
  });
  cont.querySelectorAll('tbody tr').forEach((tr) => {
    tr.addEventListener('click', () => abrir(area, tr.dataset.id));
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') abrir(area, tr.dataset.id);
    });
  });
}

/* ---------------- detalle con pagos ---------------- */

async function abrir(area, id) {
  const zona = area.querySelector('#ped-detalle');
  let d;
  try {
    d = await api.get(`/pedidos/${id}`);
  } catch (e) {
    notificar(e.message, 'error');
    return;
  }
  const p = d.pedido;
  const pct = Number(p.total) ? Math.min(100, (Number(p.totalPagado) / Number(p.total)) * 100) : 0;
  const puedeCobrar = gestiona && p.estado !== 'ANULADO' && Number(p.saldo) > 0;

  zona.innerHTML = `
    <div class="cortina" data-cerrar></div>
    <aside class="cajon" role="dialog" aria-modal="true" aria-labelledby="ped-titulo">
      <header class="cajon__cab">
        <div>
          <p class="suave mono">${escapar(p.nroPedido)} · ${escapar(p.nroCotizacion)}</p>
          <h2 id="ped-titulo">${escapar(p.cliente)}</h2>
          <p class="suave">${fechaHora(p.fechaSolicitud)} · Solicitado por ${escapar(p.vendedor)}${d.clienteTelefono ? ` · ${escapar(d.clienteTelefono)}` : ''}</p>
        </div>
        <button type="button" class="icono-boton" data-cerrar aria-label="Cerrar">×</button>
      </header>
      <div class="cajon__cuerpo">
        <div class="cajon__estado">
          <span class="estado estado--ped-${p.estado.toLowerCase()}">${ESTADOS[p.estado]}</span>
          <span class="estado estado--pago-${p.estadoPago.toLowerCase()}">${PAGO[p.estadoPago]}</span>
          ${d.validadoPor ? `<span class="suave">Validado por ${escapar(d.validadoPor)} · ${fechaHora(d.fechaValidacion)}</span>` : ''}
        </div>

        <section class="saldo">
          <div class="saldo__fila"><span>Total del pedido</span><strong>${bs(p.total)}</strong></div>
          <div class="medidor medidor--pago" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="Porcentaje pagado">
            <span style="--p:${pct}%"></span>
          </div>
          <div class="saldo__fila saldo__fila--sub"><span>Pagado (${Math.round(pct)} %)</span><span>${bs(p.totalPagado)}</span></div>
          <div class="saldo__fila saldo__fila--grande"><span>Saldo pendiente</span><strong id="saldo-actual">${bs(p.saldo)}</strong></div>
        </section>

        ${
          puedeCobrar
            ? `<form class="form-pago" id="form-pago" novalidate>
                <h3>Registrar ${Number(p.totalPagado) > 0 ? 'pago' : 'adelanto'}</h3>
                <div class="seg-medida seg-medida--bloque" role="radiogroup" aria-label="Tipo de cobro">
                  <button type="button" role="radio" data-tipo="ADELANTO" class="${Number(p.totalPagado) > 0 ? '' : 'es-activo'}">Adelanto</button>
                  <button type="button" role="radio" data-tipo="PAGO" class="${Number(p.totalPagado) > 0 ? 'es-activo' : ''}">Pago</button>
                </div>
                <div class="rejilla-pago">
                  <label>Monto
                    <span class="campo-num"><input name="monto" inputmode="decimal" value="${String(Number(p.totalPagado) > 0 ? p.saldo : d.adelantoSugerido).replace('.', ',')}" /><span class="campo-num__sufijo">Bs</span></span>
                  </label>
                  <label>Método
                    <select name="metodo">${Object.entries(METODOS).map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>
                  </label>
                  <label class="rejilla-pago__ancho">Referencia / comprobante<input name="referencia" maxlength="50" placeholder="Opcional" /></label>
                </div>
                <div class="atajos">
                  <button type="button" class="chip" data-monto="${d.adelantoSugerido}">Adelanto 20 % · ${bs(d.adelantoSugerido)}</button>
                  <button type="button" class="chip" data-monto="${p.saldo}">Saldo total · ${bs(p.saldo)}</button>
                </div>
                <p class="nuevo-saldo" id="nuevo-saldo" aria-live="polite"></p>
                <p class="error" id="err-pago" role="alert" hidden></p>
                <button type="submit" class="boton boton--bloque">${icono('cobrar', 'ico ico--sm')} Registrar cobro</button>
              </form>`
            : ''
        }

        <section>
          <h3 class="subtitulo">Pagos registrados</h3>
          ${
            d.pagos.length
              ? `<ul class="lista-pagos">
                  ${d.pagos
                    .map(
                      (g) => `
                    <li>
                      <div><strong>${g.tipo === 'ADELANTO' ? 'Adelanto' : 'Pago'}</strong> <small class="suave">· ${METODOS[g.metodo]}${g.referencia ? ` · ${escapar(g.referencia)}` : ''}</small>
                        <small class="suave bloque">${fechaHora(g.fecha)} · ${escapar(g.usuario)}</small></div>
                      <span class="lista-pagos__monto">${bs(g.monto)}</span>
                    </li>`,
                    )
                    .join('')}
                </ul>`
              : '<p class="suave">Sin pagos registrados.</p>'
          }
        </section>
        ${d.observacion ? `<p class="suave">Obs.: ${escapar(d.observacion)}</p>` : ''}
      </div>
      <footer class="cajon__pie">
        ${gestiona && p.estado === 'SOLICITADO' ? '<button type="button" class="boton" id="ped-validar">Validar pedido</button>' : ''}
        ${gestiona && p.estado !== 'ANULADO' && Number(p.totalPagado) === 0 ? '<button type="button" class="boton boton--peligro-sec" id="ped-anular">Anular</button>' : ''}
        ${!gestiona ? '<p class="suave pie-nota">La validación y los cobros los realiza el asesor comercial.</p>' : ''}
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
  zona.querySelector('.cajon [data-cerrar]').focus();

  const recargar = () => {
    cargar(area);
    abrir(area, id);
  };
  zona.querySelector('#ped-validar')?.addEventListener('click', async () => {
    try {
      await api.patch(`/pedidos/${id}/validar`);
      notificar(`Pedido ${p.nroPedido} validado`);
      recargar();
    } catch (e) {
      notificar(e.message, 'error', 6000);
    }
  });
  zona.querySelector('#ped-anular')?.addEventListener('click', async () => {
    if (!window.confirm(`¿Anular el pedido ${p.nroPedido}? Esta acción no se puede deshacer.`)) return;
    try {
      await api.patch(`/pedidos/${id}/anular`);
      notificar(`Pedido ${p.nroPedido} anulado`, 'info');
      recargar();
    } catch (e) {
      notificar(e.message, 'error', 6000);
    }
  });

  const form = zona.querySelector('#form-pago');
  if (!form) return;
  let tipo = Number(p.totalPagado) > 0 ? 'PAGO' : 'ADELANTO';
  const monto = form.querySelector('[name="monto"]');
  const nuevo = form.querySelector('#nuevo-saldo');
  const err = form.querySelector('#err-pago');
  const vista = () => {
    const m = num(monto.value);
    if (!(m > 0)) {
      nuevo.textContent = '';
      return;
    }
    const restante = Math.round((Number(p.saldo) - m) * 100) / 100;
    nuevo.innerHTML =
      restante < 0
        ? `<span class="texto-error">Supera el saldo pendiente (${bs(p.saldo)})</span>`
        : `Saldo después del cobro: <strong>${bs(restante)}</strong>${restante === 0 ? ' · quedará <strong>pagado</strong>' : ''}`;
  };
  monto.addEventListener('input', vista);
  form.querySelectorAll('[data-tipo]').forEach((b) =>
    b.addEventListener('click', () => {
      tipo = b.dataset.tipo;
      form.querySelectorAll('[data-tipo]').forEach((x) => x.classList.toggle('es-activo', x === b));
    }),
  );
  form.querySelectorAll('[data-monto]').forEach((b) =>
    b.addEventListener('click', () => {
      monto.value = String(b.dataset.monto).replace('.', ',');
      vista();
    }),
  );
  vista();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    const m = Math.round(num(monto.value) * 100) / 100;
    if (!(m > 0) || m > Number(p.saldo)) {
      err.textContent = `Ingrese un monto entre Bs 0,01 y ${bs(p.saldo)}.`;
      err.hidden = false;
      return;
    }
    const datos = Object.fromEntries(new FormData(form));
    const boton = form.querySelector('[type="submit"]');
    boton.disabled = true;
    try {
      const r = await api.post(`/pedidos/${id}/pagos`, { monto: m, metodo: datos.metodo, tipo, referencia: datos.referencia || null });
      notificar(`${tipo === 'ADELANTO' ? 'Adelanto' : 'Pago'} de ${bs(m)} registrado · saldo ${bs(r.pedido.saldo)}`);
      recargar();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      boton.disabled = false;
    }
  });
}
