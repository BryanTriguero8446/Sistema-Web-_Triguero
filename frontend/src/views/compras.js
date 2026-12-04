// Compras a proveedores (administrador y almacén) y cuentas por pagar (administrador).
// En dólares se aplica el tipo de cambio oficial vigente y queda congelado. El
// transporte y otros costos se prorratean en el costo unitario. Al recibir la
// mercadería se registra la entrada COMPRA en el Kardex (recalcula el costo promedio).
import { api } from '../api/http.js';
import { notificar } from '../ui/notificacion.js';
import { icono } from '../ui/iconos.js';
import { bs, cantidad, tc as fmtTc, fechaCorta, escapar } from '../ui/formato.js';
import { abrirModal, ErrorFormulario, numero, hoyIso } from '../ui/modal.js';
import { crearBuscador } from '../ui/buscador.js';
import { kpi, paginacion, abrirCajon, dato } from '../ui/comun.js';
import { tablaCuentas, abrirCuenta } from './cuentasCobrar.js';

const ESTADO = { PENDIENTE: 'Por recibir', RECIBIDA: 'Recibida', ANULADA: 'Anulada' };
const CLASE = { PENDIENTE: 'estado--pendiente', RECIBIDA: 'estado--aceptada', ANULADA: 'estado--vencida' };
const CONDICION = { CONTADO: 'Contado', CREDITO: 'Crédito', ANTICIPADO: 'Anticipado' };
const primerDiaMes = () => `${hoyIso().slice(0, 8)}01`;
const filtro = { desde: primerDiaMes(), hasta: hoyIso(), estado: '', q: '', pagina: 0, pestana: 'compras', cuentas: 'ABIERTAS' };
let admin = false;

const opciones = (obj, actual = '') => Object.entries(obj).map(([v, t]) => `<option value="${v}" ${v === actual ? 'selected' : ''}>${t}</option>`).join('');

export function vistaCompras(area, _modulo, usuario) {
  admin = usuario?.rol === 'ADMINISTRADOR';
  if (!admin) filtro.pestana = 'compras';
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Compras</h1>
          <p class="modulo__sub">Registre las compras a fábricas e importadoras y su recepción en almacén${admin ? '; controle las cuentas por pagar' : ''}.</p>
        </div>
        <button type="button" class="boton" id="cp-nueva">${icono('mas', 'ico ico--xs')} Nueva compra</button>
      </header>
      ${
        admin
          ? `<nav class="pestanas aparece" role="tablist">
              <button type="button" class="pestana ${filtro.pestana === 'compras' ? 'es-activo' : ''}" data-pestana="compras" role="tab">Compras</button>
              <button type="button" class="pestana ${filtro.pestana === 'pagar' ? 'es-activo' : ''}" data-pestana="pagar" role="tab">Cuentas por pagar</button>
            </nav>`
          : ''
      }
      <div id="cp-contenido"></div>
      <div id="cp-capa"></div>
    </section>`;
  area.querySelector('#cp-nueva').addEventListener('click', () => nuevaCompra(area));
  area.querySelectorAll('[data-pestana]').forEach((b) =>
    b.addEventListener('click', () => {
      filtro.pestana = b.dataset.pestana;
      area.querySelectorAll('[data-pestana]').forEach((x) => x.classList.toggle('es-activo', x === b));
      pintarPestana(area);
    }),
  );
  pintarPestana(area);
}

function pintarPestana(area) {
  const cont = area.querySelector('#cp-contenido');
  if (filtro.pestana === 'pagar') {
    cont.innerHTML = '<div id="cp-cuentas"></div>';
    tablaCuentas(cont.querySelector('#cp-cuentas'), {
      tipo: 'pagar',
      filtro: filtro.cuentas,
      alFiltrar: (f) => (filtro.cuentas = f),
      capa: area.querySelector('#cp-capa'),
    });
    return;
  }
  cont.innerHTML = `
    <div class="kpis aparece" id="cp-kpis"></div>
    <section class="tarjeta aparece" style="--i:1">
      <div class="filtros filtros--kardex">
        <label class="etq-campo">Desde<input type="date" id="cp-desde" value="${filtro.desde}" max="${hoyIso()}" /></label>
        <label class="etq-campo">Hasta<input type="date" id="cp-hasta" value="${filtro.hasta}" max="${hoyIso()}" /></label>
        <label class="etq-campo">Estado<select class="filtros__select" id="cp-estado"><option value="">Todos</option>${opciones(ESTADO, filtro.estado)}</select></label>
        <input type="search" class="filtros__buscar" id="cp-q" placeholder="Buscar por N.º, factura o proveedor…" aria-label="Buscar compra" value="${escapar(filtro.q)}" />
      </div>
      <div id="cp-tabla"></div>
    </section>`;
  const cambio = (campo, valor) => {
    filtro[campo] = valor;
    filtro.pagina = 0;
    cargarCompras(area);
  };
  cont.querySelector('#cp-desde').addEventListener('change', (e) => cambio('desde', e.target.value || primerDiaMes()));
  cont.querySelector('#cp-hasta').addEventListener('change', (e) => cambio('hasta', e.target.value || hoyIso()));
  cont.querySelector('#cp-estado').addEventListener('change', (e) => cambio('estado', e.target.value));
  let t;
  cont.querySelector('#cp-q').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => cambio('q', e.target.value), 250);
  });
  cargarCompras(area);
}

async function cargarCompras(area) {
  const cont = area.querySelector('#cp-tabla');
  if (!cont) return;
  cont.innerHTML = '<div class="es-cargando" style="padding:1rem 0"><span class="hueso"></span><span class="hueso"></span></div>';
  const qs = new URLSearchParams({ desde: filtro.desde, hasta: filtro.hasta, pagina: filtro.pagina, tamanio: 20 });
  if (filtro.estado) qs.set('estado', filtro.estado);
  if (filtro.q.trim()) qs.set('q', filtro.q.trim());
  let r;
  try {
    r = await api.get(`/compras?${qs}`);
  } catch (e) {
    cont.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  const s = r.resumen;
  area.querySelector('#cp-kpis').innerHTML =
    kpi('Compras del periodo', s.cantidad, `${fechaCorta(filtro.desde)} – ${fechaCorta(filtro.hasta)}`) +
    kpi('Total comprado', bs(s.total), 'en bolivianos') +
    kpi('Por recibir', bs(s.pendientesRecibir), 'mercadería pendiente', Number(s.pendientesRecibir) > 0 ? 'kpi--alerta' : '') +
    kpi('A crédito', bs(s.credito), 'genera cuentas por pagar');
  const p = r.pagina;
  if (!p.contenido.length) {
    cont.innerHTML = '<div class="vacio"><p>No hay compras con esos filtros.</p></div>';
    return;
  }
  cont.innerHTML = `
    <div class="tabla-env">
      <table class="tabla tabla--clic">
        <thead><tr>
          <th scope="col">Compra</th><th scope="col">Proveedor</th><th scope="col">Condición</th><th scope="col">Estado</th><th scope="col" class="num">Total Bs</th><th scope="col"><span class="sr">Acciones</span></th>
        </tr></thead>
        <tbody>
          ${p.contenido
            .map(
              (c) => `
            <tr data-ver="${c.id}" tabindex="0" aria-label="Ver compra ${escapar(c.nro)}">
              <th scope="row"><span class="mono">${escapar(c.nro)}</span><small class="suave bloque">${fechaCorta(c.fechaCompra)}${c.nroDocumento ? ` · Doc. ${escapar(c.nroDocumento)}` : ''}</small></th>
              <td>${escapar(c.proveedor)}<small class="suave bloque">${c.moneda === 'USD' ? `USD · TC ${fmtTc(c.tc)}` : 'Bolivianos'}</small></td>
              <td>${CONDICION[c.condicionPago]}${c.saldoPagar != null && Number(c.saldoPagar) > 0 && admin ? `<small class="texto-peligro bloque">saldo ${bs(c.saldoPagar)}</small>` : ''}</td>
              <td><span class="estado ${CLASE[c.estado]}">${ESTADO[c.estado]}</span>${c.fechaRecepcion ? `<small class="suave bloque">${fechaCorta(c.fechaRecepcion)}</small>` : ''}</td>
              <td class="num ${c.estado === 'ANULADA' ? 'suave tachado' : ''}">${bs(c.totalBs)}</td>
              <td class="acciones"><div class="acciones__grupo">${c.estado === 'PENDIENTE' ? `<button type="button" class="boton boton--sm" data-recibir="${c.id}">Recibir</button>` : ''}</div></td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
  paginacion(cont, p, (n) => {
    filtro.pagina = n;
    cargarCompras(area);
  });
  cont.querySelectorAll('[data-recibir]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      recibir(area, p.contenido.find((c) => String(c.id) === b.dataset.recibir));
    }),
  );
  cont.querySelectorAll('[data-ver]').forEach((tr) => {
    tr.addEventListener('click', () => verCompra(area, tr.dataset.ver));
    tr.addEventListener('keydown', (e) => e.key === 'Enter' && e.target === tr && verCompra(area, tr.dataset.ver));
  });
}

function recibir(area, c) {
  abrirModal(area.querySelector('#cp-capa'), {
    titulo: `Recibir compra ${c.nro}`,
    boton: 'Registrar recepción',
    cuerpo: `
      <p class="nota-campo"><strong>${escapar(c.proveedor)}</strong> · ${bs(c.totalBs)}</p>
      <label>Fecha de recepción<input type="date" name="fecha" value="${hoyIso()}" min="${c.fechaCompra}" max="${hoyIso()}" required /></label>
      <p class="nota-campo">Se registrará la entrada al Kardex de cada producto con su costo unitario en Bs.</p>`,
    enviar: async (d) => {
      await api.patch(`/compras/${c.id}/recibir`, { fecha: d.fecha || hoyIso() });
      notificar(`Compra ${c.nro} recibida: stock actualizado`);
      cargarCompras(area);
    },
  });
}

/* ---------- nueva compra ---------- */

async function nuevaCompra(area) {
  let proveedores;
  try {
    proveedores = await api.get('/proveedores');
  } catch (e) {
    notificar(e.message, 'error');
    return;
  }
  if (!proveedores.length) {
    notificar('Registre primero un proveedor en Clientes y proveedores', 'error');
    return;
  }
  const st = { lineas: [], tc: null };
  const { form } = abrirModal(area.querySelector('#cp-capa'), {
    titulo: 'Nueva compra',
    boton: 'Registrar compra',
    ancha: true,
    cuerpo: `
      <div class="rejilla-transporte">
        <label class="rejilla-pago__ancho">Proveedor *<select name="idProveedor" id="cp-prov">${proveedores
          .map((p) => `<option value="${p.id}" data-moneda="${p.monedaHabitual || 'BOB'}">${escapar(p.razonSocial)}${p.tipo ? ` · ${p.tipo === 'FABRICA' ? 'Fábrica' : 'Importadora'}` : ''}</option>`)
          .join('')}</select></label>
        <label>Fecha de compra *<input type="date" name="fechaCompra" id="cp-fecha" value="${hoyIso()}" max="${hoyIso()}" required /></label>
        <label>N.º factura / documento<input name="nroDocumento" maxlength="30" placeholder="Opcional" /></label>
        <label>Moneda<select name="moneda" id="cp-moneda"><option value="BOB">Bolivianos (Bs)</option><option value="USD">Dólares (USD)</option></select></label>
        <label>Condición de pago<select name="condicionPago" id="cp-cond">${opciones(CONDICION, 'CONTADO')}</select></label>
        <label id="cp-venc-l" style="display:none">Vence el *<input type="date" name="fechaVencimiento" id="cp-venc" min="${hoyIso()}" value="${hoyIso(30)}" /></label>
      </div>
      <p class="nota-campo" id="cp-tc"></p>
      <fieldset class="grupo-campos">
        <legend>Productos</legend>
        <div id="cp-buscar"></div>
        <div id="cp-lineas"></div>
      </fieldset>
      <div class="rejilla-transporte">
        <label>Transporte (Bs)<input name="costoTransporte" id="cp-trans" inputmode="decimal" placeholder="0,00" /></label>
        <label>Otros costos (Bs)<input name="otrosCostos" id="cp-otros" inputmode="decimal" placeholder="Estiba, aduana…" /></label>
        <label class="rejilla-pago__ancho">Observación<input name="observacion" maxlength="200" placeholder="Opcional" /></label>
        <label class="casilla casilla--alineada"><input type="checkbox" name="recibida" checked /> La mercadería ya llegó (registrar entrada al Kardex)</label>
      </div>
      <div class="resumen-compra" id="cp-resumen"></div>`,
    enviar: async (d) => {
      if (!st.lineas.length) throw new ErrorFormulario('Agregue al menos un producto.');
      for (const l of st.lineas) {
        if (!(l.cantidad > 0)) throw new ErrorFormulario(`Indique la cantidad de ${l.nombre}.`);
        if (l.precio == null || Number.isNaN(l.precio) || l.precio < 0) throw new ErrorFormulario(`Indique el precio unitario de ${l.nombre}.`);
      }
      const trans = numero(d.costoTransporte) ?? 0;
      const otros = numero(d.otrosCostos) ?? 0;
      if (Number.isNaN(trans) || Number.isNaN(otros) || trans < 0 || otros < 0) throw new ErrorFormulario('Revise los costos adicionales.');
      if (d.moneda === 'USD' && !st.tc) throw new ErrorFormulario('No hay tipo de cambio oficial para esa fecha.');
      if (d.condicionPago === 'CREDITO' && !d.fechaVencimiento) throw new ErrorFormulario('Indique el vencimiento del crédito.');
      const c = await api.post('/compras', {
        idProveedor: Number(d.idProveedor),
        nroDocumento: d.nroDocumento?.trim() || null,
        fechaCompra: d.fechaCompra,
        moneda: d.moneda,
        condicionPago: d.condicionPago,
        fechaVencimiento: d.condicionPago === 'CREDITO' ? d.fechaVencimiento : null,
        costoTransporte: trans,
        otrosCostos: otros,
        recibida: d.recibida === 'on',
        observacion: d.observacion?.trim() || null,
        items: st.lineas.map((l) => ({ idProducto: l.id, cantidad: l.cantidad, precioUnitario: l.precio })),
      });
      notificar(`Compra ${c.compra.nro} registrada por ${bs(c.compra.totalBs)}${c.compra.estado === 'RECIBIDA' ? ' · stock actualizado' : ''}`);
      cargarCompras(area);
    },
  });

  const moneda = () => form.querySelector('#cp-moneda').value;
  const resumen = () => {
    const factor = moneda() === 'USD' ? Number(st.tc?.valor || 0) : 1;
    const sub = st.lineas.reduce((s, l) => s + (l.cantidad || 0) * (l.precio || 0), 0);
    const adic = Math.max(0, numero(form.querySelector('#cp-trans').value) || 0) + Math.max(0, numero(form.querySelector('#cp-otros').value) || 0);
    form.querySelector('#cp-resumen').innerHTML = `
      <span>Subtotal ${moneda() === 'USD' ? `<strong>USD ${fmtTc(sub)}</strong> → ` : ''}<strong>${bs(sub * factor)}</strong></span>
      ${adic ? `<span>Costos adicionales <strong>${bs(adic)}</strong></span>` : ''}
      <span>Total <strong>${bs(sub * factor + adic)}</strong></span>`;
  };
  const cargarTc = async () => {
    const nota = form.querySelector('#cp-tc');
    if (moneda() !== 'USD') {
      st.tc = null;
      nota.textContent = '';
      resumen();
      return;
    }
    try {
      st.tc = await api.get(`/compras/tipo-cambio?fecha=${form.querySelector('#cp-fecha').value || hoyIso()}`);
      nota.innerHTML = `Tipo de cambio oficial aplicado: <strong>${fmtTc(st.tc.valor)}</strong> (del ${fechaCorta(st.tc.fecha)}). Queda congelado en la compra.`;
    } catch (e) {
      st.tc = null;
      nota.innerHTML = `<span class="texto-peligro">${escapar(e.message)}</span>`;
    }
    resumen();
  };
  const pintarLineas = () => {
    const cont = form.querySelector('#cp-lineas');
    const mon = moneda() === 'USD' ? 'USD' : 'Bs';
    if (!st.lineas.length) {
      cont.innerHTML = '<p class="nota-campo">Busque y agregue productos.</p>';
      resumen();
      return;
    }
    cont.innerHTML = `
      <table class="tabla tabla--pv tabla--compra">
        <thead><tr><th scope="col">Producto</th><th scope="col" class="num">Cantidad</th><th scope="col" class="num">Precio unit. (${mon})</th><th scope="col"><span class="sr">Quitar</span></th></tr></thead>
        <tbody>
          ${st.lineas
            .map(
              (l, i) => `
            <tr>
              <td><strong>${escapar(l.nombre)}</strong><small class="suave bloque">${escapar(l.codigo)} · stock ${cantidad(l.stock)} ${escapar(l.unidad)}</small></td>
              <td class="num"><input class="campo-num" data-cant="${i}" inputmode="decimal" value="${l.cantidad ?? ''}" aria-label="Cantidad de ${escapar(l.nombre)}" /></td>
              <td class="num"><input class="campo-num" data-precio="${i}" inputmode="decimal" value="${l.precio ?? ''}" aria-label="Precio de ${escapar(l.nombre)}" /></td>
              <td><button type="button" class="icono-boton" data-quitar="${i}" aria-label="Quitar ${escapar(l.nombre)}">×</button></td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>`;
    cont.querySelectorAll('[data-cant]').forEach((inp) =>
      inp.addEventListener('input', () => {
        st.lineas[Number(inp.dataset.cant)].cantidad = numero(inp.value);
        resumen();
      }),
    );
    cont.querySelectorAll('[data-precio]').forEach((inp) =>
      inp.addEventListener('input', () => {
        st.lineas[Number(inp.dataset.precio)].precio = numero(inp.value);
        resumen();
      }),
    );
    cont.querySelectorAll('[data-quitar]').forEach((b) =>
      b.addEventListener('click', () => {
        st.lineas.splice(Number(b.dataset.quitar), 1);
        pintarLineas();
      }),
    );
    resumen();
  };

  crearBuscador(form.querySelector('#cp-buscar'), {
    placeholder: 'Buscar producto por nombre o código…',
    etiqueta: 'Buscar producto',
    buscar: (q) => api.get(`/productos?q=${encodeURIComponent(q)}&limite=12`),
    render: (p) => `<strong>${escapar(p.nombre)}</strong> <small class="suave">${escapar(p.codigo)} · stock ${cantidad(p.stockActual)} ${escapar(p.unidad)}</small>`,
    alElegir: (p) => {
      if (st.lineas.some((l) => l.id === p.id)) {
        notificar(`${p.nombre} ya está en la compra`, 'error');
        return;
      }
      st.lineas.push({ id: p.id, codigo: p.codigo, nombre: p.nombre, unidad: p.unidad, stock: p.stockActual, cantidad: null, precio: null });
      pintarLineas();
      form.querySelector(`[data-cant="${st.lineas.length - 1}"]`)?.focus();
    },
  });
  const prov = form.querySelector('#cp-prov');
  const sugerirMoneda = () => {
    form.querySelector('#cp-moneda').value = prov.selectedOptions[0]?.dataset.moneda === 'USD' ? 'USD' : 'BOB';
    cargarTc();
    pintarLineas();
  };
  prov.addEventListener('change', sugerirMoneda);
  form.querySelector('#cp-moneda').addEventListener('change', () => {
    cargarTc();
    pintarLineas();
  });
  form.querySelector('#cp-fecha').addEventListener('change', cargarTc);
  form.querySelector('#cp-cond').addEventListener('change', (e) => {
    form.querySelector('#cp-venc-l').style.display = e.target.value === 'CREDITO' ? '' : 'none';
  });
  form.querySelector('#cp-trans').addEventListener('input', resumen);
  form.querySelector('#cp-otros').addEventListener('input', resumen);
  sugerirMoneda();
}

/* ---------- detalle ---------- */

async function verCompra(area, id) {
  let d;
  try {
    d = await api.get(`/compras/${id}`);
  } catch (e) {
    notificar(e.message, 'error');
    return;
  }
  const c = d.compra;
  const usd = c.moneda === 'USD';
  const { zona, cerrar } = abrirCajon(area.querySelector('#cp-capa'), {
    antetitulo: escapar(c.nro),
    titulo: `Compra ${bs(c.totalBs)}`,
    sub: `${escapar(c.proveedor)} · ${fechaCorta(c.fechaCompra)}`,
    cuerpo: `
      <div class="cajon__estado"><span class="estado ${CLASE[c.estado]}">${ESTADO[c.estado]}</span>${c.usuario ? `<span class="suave">Registró ${escapar(c.usuario)}</span>` : ''}</div>
      <section>
        <dl class="ficha">
          ${dato('Documento', escapar(c.nroDocumento || ''))}
          ${dato('Moneda', usd ? `Dólares · TC ${fmtTc(c.tc)}` : 'Bolivianos')}
          ${dato('Condición', CONDICION[c.condicionPago])}
          ${dato('Recepción', c.fechaRecepcion ? fechaCorta(c.fechaRecepcion) : '')}
          ${admin && d.vencimiento ? dato('Vence', fechaCorta(d.vencimiento)) : ''}
          ${admin && c.saldoPagar != null ? dato('Saldo por pagar', `<strong class="${Number(c.saldoPagar) > 0 ? 'texto-peligro' : 'texto-ok'}">${bs(c.saldoPagar)}</strong>`) : ''}
          ${dato('Observación', escapar(d.observacion || ''))}
        </dl>
      </section>
      <section>
        <h3 class="cajon__sub">Productos</h3>
        <ul class="carga">${d.lineas
          .map(
            (l) => `
          <li class="carga__item">
            <div><strong>${escapar(l.producto)}</strong><small class="suave bloque">${cantidad(l.cantidad)} ${escapar(l.unidad)} × ${usd ? `USD ${fmtTc(l.precioOrigen)}` : bs(l.precioOrigen)}${Number(l.costoAdicional) > 0 ? ` + ${bs(l.costoAdicional)} adic.` : ''} = ${bs(l.costoUnitarioBs)} c/u</small></div>
            <span class="carga__cant">${bs(l.subtotalBs)}</span>
          </li>`,
          )
          .join('')}</ul>
        <dl class="pv-totales">
          <div><dt>Subtotal ${usd ? 'USD' : 'Bs'}</dt><dd>${usd ? fmtTc(d.subtotalOrigen) : bs(d.subtotalOrigen)}</dd></div>
          ${Number(d.costoTransporte) > 0 ? `<div><dt>Transporte</dt><dd>${bs(d.costoTransporte)}</dd></div>` : ''}
          ${Number(d.otrosCostos) > 0 ? `<div><dt>Otros costos</dt><dd>${bs(d.otrosCostos)}</dd></div>` : ''}
          <div class="pv-totales__total"><dt>Total Bs</dt><dd>${bs(c.totalBs)}</dd></div>
        </dl>
      </section>`,
    pie: `${admin && c.estado !== 'ANULADA' ? '<button type="button" class="boton boton--peligro-sec" id="cp-anular">Anular</button>' : ''}${
      admin && d.idCuentaPagar && Number(c.saldoPagar) > 0 ? '<button type="button" class="boton boton--sec" id="cp-pagar">Ver cuenta por pagar</button>' : ''
    }${c.estado === 'PENDIENTE' ? '<button type="button" class="boton boton--sec" id="cp-recibir">Recibir</button>' : ''}`,
  });
  zona.querySelector('#cp-recibir')?.addEventListener('click', () => {
    cerrar();
    recibir(area, c);
  });
  zona.querySelector('#cp-pagar')?.addEventListener('click', () => {
    cerrar();
    abrirCuenta(area.querySelector('#cp-capa'), 'pagar', d.idCuentaPagar, () => cargarCompras(area));
  });
  zona.querySelector('#cp-anular')?.addEventListener('click', () => {
    cerrar();
    abrirModal(area.querySelector('#cp-capa'), {
      titulo: `Anular compra ${c.nro}`,
      boton: 'Anular compra',
      cuerpo: `
        <p class="nota-campo">La compra queda como <strong>anulada</strong>${c.estado === 'RECIBIDA' ? ' y la mercadería sale del Kardex como devolución al proveedor' : ''}${d.idCuentaPagar ? '; se elimina la cuenta por pagar' : ''}.</p>
        <label>Motivo *<input name="motivo" maxlength="150" required /></label>`,
      enviar: async (f) => {
        if (!f.motivo.trim()) throw new ErrorFormulario('Indique el motivo.');
        await api.patch(`/compras/${c.id}/anular`, { motivo: f.motivo.trim() });
        notificar(`Compra ${c.nro} anulada`);
        cargarCompras(area);
      },
    });
  });
}
