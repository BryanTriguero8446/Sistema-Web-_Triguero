// Cuentas por cobrar (ventas a crédito) y, reutilizando las mismas piezas,
// cuentas por pagar (compras a crédito, dentro del módulo de Compras).
// Estados: Pendiente → Parcial → Pagada; Vencida si pasa la fecha con saldo.
import { api } from '../api/http.js';
import { notificar } from '../ui/notificacion.js';
import { bs, fechaCorta, escapar } from '../ui/formato.js';
import { abrirModal, ErrorFormulario, numero } from '../ui/modal.js';
import { kpi, fechaHora, abrirCajon, dato } from '../ui/comun.js';

const ESTADO = { PENDIENTE: 'Pendiente', PARCIAL: 'Parcial', PAGADA: 'Pagada', VENCIDA: 'Vencida' };
const CLASE = { PENDIENTE: 'estado--pendiente', PARCIAL: 'estado--parcial', PAGADA: 'estado--aceptada', VENCIDA: 'estado--vencida' };
const METODO = { EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia', QR: 'QR' };
const TEXTOS = {
  cobrar: { ruta: '/cuentas-cobrar', tercero: 'Cliente', terceros: 'clientes', accion: 'Registrar cobro', metodos: ['EFECTIVO', 'TRANSFERENCIA', 'QR'], mes: 'Cobrado este mes', total: 'Por cobrar', doc: 'Venta' },
  pagar: { ruta: '/cuentas-pagar', tercero: 'Proveedor', terceros: 'proveedores', accion: 'Registrar pago', metodos: ['EFECTIVO', 'TRANSFERENCIA'], mes: 'Pagado este mes', total: 'Por pagar', doc: 'Compra' },
};
const FILTROS = [['ABIERTAS', 'Con saldo'], ['VENCIDA', 'Vencidas'], ['PARCIAL', 'Parciales'], ['PAGADA', 'Pagadas'], ['TODAS', 'Todas']];

const estadoVista = { filtro: 'ABIERTAS' };

export function vistaCuentasCobrar(area) {
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Cuentas por cobrar</h1>
          <p class="modulo__sub">Ventas a crédito de clientes fijos (hasta 3 días). Registre los cobros y controle las cuentas vencidas.</p>
        </div>
      </header>
      <div id="cc-cuentas"></div>
      <div id="cc-capa"></div>
    </section>`;
  tablaCuentas(area.querySelector('#cc-cuentas'), {
    tipo: 'cobrar',
    filtro: estadoVista.filtro,
    alFiltrar: (f) => (estadoVista.filtro = f),
    capa: area.querySelector('#cc-capa'),
  });
}

/** Tabla con KPIs, principales deudores y filtros. tipo: 'cobrar' | 'pagar'. */
export function tablaCuentas(cont, { tipo, filtro, alFiltrar, capa }) {
  const tx = TEXTOS[tipo];
  const st = { filtro, q: '' };
  cont.innerHTML = `
    <div class="kpis aparece" data-kpis></div>
    <div class="rejilla rejilla--par aparece" style="--i:1">
      <section class="tarjeta" data-deudores></section>
      <section class="tarjeta">
        <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo">Cómo se calcula</h2></div></header>
        <p class="nota-campo">${
          tipo === 'cobrar'
            ? 'Cada venta a crédito genera una cuenta con vencimiento según los días de crédito del cliente (0 a 3). Con cuentas vencidas no se le vende a crédito hasta que regularice.'
            : 'Cada compra a crédito genera una cuenta con la fecha de vencimiento acordada con el proveedor. Los pagos se descuentan del saldo.'
        }</p>
      </section>
    </div>
    <section class="tarjeta aparece" style="--i:2">
      <div class="filtros">
        <input type="search" class="filtros__buscar" data-q placeholder="Buscar ${tx.tercero.toLowerCase()} o N.º de ${tx.doc.toLowerCase()}…" aria-label="Buscar cuenta" />
        <div class="chips" role="group" aria-label="Filtrar">
          ${FILTROS.map(([v, t]) => `<button type="button" class="chip ${st.filtro === v ? 'es-activo' : ''}" data-filtro="${v}" aria-pressed="${st.filtro === v}">${t}</button>`).join('')}
        </div>
      </div>
      <div data-tabla></div>
    </section>`;
  const cargar = async () => {
    const tabla = cont.querySelector('[data-tabla]');
    tabla.innerHTML = '<div class="es-cargando" style="padding:1rem 0"><span class="hueso"></span><span class="hueso"></span></div>';
    const qs = new URLSearchParams({ filtro: st.filtro });
    if (st.q.trim()) qs.set('q', st.q.trim());
    let r;
    try {
      r = await api.get(`${tx.ruta}?${qs}`);
    } catch (e) {
      tabla.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
      return;
    }
    const s = r.resumen;
    cont.querySelector('[data-kpis]').innerHTML =
      kpi(tx.total, bs(s.saldo), `${s.cuentasAbiertas} ${s.cuentasAbiertas === 1 ? 'cuenta abierta' : 'cuentas abiertas'}`) +
      kpi('Vencido', bs(s.vencido), `${s.vencidas} ${s.vencidas === 1 ? 'cuenta vencida' : 'cuentas vencidas'}`, Number(s.vencido) > 0 ? 'kpi--peligro' : '') +
      kpi('Al día', bs(Number(s.saldo) - Number(s.vencido)), 'dentro del plazo') +
      kpi(tx.mes, bs(s.cobradoMes), 'abonos registrados');
    cont.querySelector('[data-deudores]').innerHTML = `
      <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo">Principales ${tx.terceros} con saldo</h2></div></header>
      ${
        s.principales.length
          ? `<ul class="lista-panel">${s.principales
              .map(
                (d) => `
              <li class="lista-panel__item ${Number(d.vencido) > 0 ? 'es-atrasado' : ''}">
                <div><strong>${escapar(d.nombre)}</strong><small class="suave bloque">${d.cuentas} ${d.cuentas === 1 ? 'cuenta' : 'cuentas'}${Number(d.vencido) > 0 ? ` · <span class="texto-peligro">vencido ${bs(d.vencido)}</span>` : ''}</small></div>
                <div class="lista-panel__der"><span class="lista-panel__monto">${bs(d.saldo)}</span></div>
              </li>`,
              )
              .join('')}</ul>`
          : `<div class="vacio"><p>No hay ${tx.terceros} con saldo pendiente.</p></div>`
      }`;
    if (!r.cuentas.length) {
      tabla.innerHTML = '<div class="vacio"><p>No hay cuentas con esos filtros.</p></div>';
      return;
    }
    tabla.innerHTML = `
      <div class="tabla-env">
        <table class="tabla tabla--clic">
          <thead><tr>
            <th scope="col">Vence</th><th scope="col">${tx.tercero}</th><th scope="col">${tx.doc}</th><th scope="col">Estado</th>
            <th scope="col" class="num">Monto</th><th scope="col" class="num">Saldo</th><th scope="col"><span class="sr">Acciones</span></th>
          </tr></thead>
          <tbody>
            ${r.cuentas
              .map(
                (c) => `
              <tr class="${c.estado === 'VENCIDA' ? 'fila-vencida' : ''}" data-ver="${c.id}" tabindex="0" aria-label="Ver cuenta de ${escapar(c.tercero)}">
                <th scope="row">${fechaCorta(c.fechaVencimiento)}${c.estado === 'VENCIDA' ? `<small class="texto-peligro bloque">${c.diasVencida} ${c.diasVencida === 1 ? 'día' : 'días'} de atraso</small>` : ''}</th>
                <td>${escapar(c.tercero)}${c.telefono ? `<small class="suave bloque">${escapar(c.telefono)}</small>` : ''}</td>
                <td><span class="mono">${escapar(c.documento)}</span><small class="suave bloque">emitida ${fechaCorta(c.fechaEmision)}</small></td>
                <td><span class="estado ${CLASE[c.estado]}">${ESTADO[c.estado]}</span></td>
                <td class="num">${bs(c.montoTotal)}</td>
                <td class="num ${Number(c.saldo) > 0 ? 'texto-peligro' : 'suave'}">${Number(c.saldo) > 0 ? bs(c.saldo) : 'Pagada'}</td>
                <td class="acciones"><div class="acciones__grupo">${Number(c.saldo) > 0 ? `<button type="button" class="boton boton--sm" data-abonar="${c.id}">${tipo === 'cobrar' ? 'Cobrar' : 'Pagar'}</button>` : ''}</div></td>
              </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>`;
    tabla.querySelectorAll('[data-abonar]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        abonar(capa, tipo, r.cuentas.find((c) => String(c.id) === b.dataset.abonar), cargar);
      }),
    );
    tabla.querySelectorAll('[data-ver]').forEach((tr) => {
      tr.addEventListener('click', () => abrirCuenta(capa, tipo, tr.dataset.ver, cargar));
      tr.addEventListener('keydown', (e) => e.key === 'Enter' && e.target === tr && abrirCuenta(capa, tipo, tr.dataset.ver, cargar));
    });
  };
  let t;
  cont.querySelector('[data-q]').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => {
      st.q = e.target.value;
      cargar();
    }, 250);
  });
  cont.querySelectorAll('[data-filtro]').forEach((b) =>
    b.addEventListener('click', () => {
      st.filtro = b.dataset.filtro;
      alFiltrar?.(st.filtro);
      cont.querySelectorAll('[data-filtro]').forEach((x) => {
        x.classList.toggle('es-activo', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      cargar();
    }),
  );
  cargar();
}

function abonar(capa, tipo, c, alTerminar) {
  const tx = TEXTOS[tipo];
  abrirModal(capa, {
    titulo: `${tx.accion} · ${c.documento}`,
    boton: tx.accion,
    cuerpo: `
      <p class="nota-campo"><strong>${escapar(c.tercero)}</strong> · saldo <strong>${bs(c.saldo)}</strong> · vence ${fechaCorta(c.fechaVencimiento)}</p>
      <div class="rejilla-transporte">
        <label>Monto (Bs) *<input name="monto" inputmode="decimal" value="${c.saldo}" required /></label>
        <label>Método<select name="metodo">${tx.metodos.map((m) => `<option value="${m}">${METODO[m]}</option>`).join('')}</select></label>
        <label class="rejilla-pago__ancho">Referencia<input name="referencia" maxlength="50" placeholder="N.º de transferencia o recibo" /></label>
      </div>`,
    enviar: async (d) => {
      const monto = numero(d.monto);
      if (!(monto > 0)) throw new ErrorFormulario('Indique un monto mayor a cero.');
      if (monto > Number(c.saldo)) throw new ErrorFormulario(`El monto supera el saldo (${bs(c.saldo)}).`);
      const r = await api.post(`${tx.ruta}/${c.id}/pagos`, { monto, metodo: d.metodo, referencia: d.referencia?.trim() || null });
      notificar(Number(r.cuenta.saldo) > 0 ? `Abono registrado · saldo ${bs(r.cuenta.saldo)}` : `Cuenta de ${c.tercero} pagada`);
      alTerminar?.();
    },
  });
}

/** Detalle de la cuenta con sus abonos. */
export async function abrirCuenta(capa, tipo, id, alTerminar) {
  const tx = TEXTOS[tipo];
  let d;
  try {
    d = await api.get(`${tx.ruta}/${id}`);
  } catch (e) {
    notificar(e.message, 'error');
    return;
  }
  const c = d.cuenta;
  const { zona, cerrar } = abrirCajon(capa, {
    antetitulo: `${tx.doc} ${escapar(c.documento)}`,
    titulo: c.tercero,
    sub: `Saldo ${bs(c.saldo)} de ${bs(c.montoTotal)}`,
    cuerpo: `
      <div class="cajon__estado"><span class="estado ${CLASE[c.estado]}">${ESTADO[c.estado]}</span>${c.estado === 'VENCIDA' ? `<span class="texto-peligro">${c.diasVencida} días de atraso</span>` : ''}</div>
      <section><dl class="ficha">
        ${dato('Emitida', fechaCorta(c.fechaEmision))}
        ${dato('Vence', fechaCorta(c.fechaVencimiento))}
        ${dato('Teléfono', escapar(c.telefono || ''))}
        ${dato('Monto', bs(c.montoTotal))}
        ${dato('Saldo', `<strong class="${Number(c.saldo) > 0 ? 'texto-peligro' : 'texto-ok'}">${bs(c.saldo)}</strong>`)}
      </dl></section>
      <section>
        <h3 class="cajon__sub">Abonos</h3>
        ${
          d.abonos.length
            ? `<ul class="carga">${d.abonos
                .map(
                  (a) => `
              <li class="carga__item">
                <div><strong>${METODO[a.metodo] || a.metodo}</strong><small class="suave bloque">${fechaHora(a.fecha)}${a.referencia ? ` · ${escapar(a.referencia)}` : ''}${a.usuario ? ` · ${escapar(a.usuario)}` : ''}</small></div>
                <span class="carga__cant">${bs(a.monto)}</span>
              </li>`,
                )
                .join('')}</ul>`
            : '<p class="nota-campo">Sin abonos registrados.</p>'
        }
      </section>`,
    pie: Number(c.saldo) > 0 ? `<button type="button" class="boton boton--sec" id="cu-abonar">${tx.accion}</button>` : '',
  });
  zona.querySelector('#cu-abonar')?.addEventListener('click', () => {
    cerrar();
    abonar(capa, tipo, c, alTerminar);
  });
}
