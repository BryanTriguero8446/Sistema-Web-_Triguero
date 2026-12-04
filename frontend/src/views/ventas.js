// Punto de venta: la venta descuenta el stock (salida VENTA del Kardex) y guarda
// el costo promedio para la utilidad. Venta directa, desde un pedido validado o
// desde una cotización vigente. Crédito solo para clientes fijos habilitados.
// Las ventas no se borran: el administrador las anula y el stock vuelve.
import { api } from '../api/http.js';
import { notificar } from '../ui/notificacion.js';
import { icono } from '../ui/iconos.js';
import { bs, cantidad, fechaCorta, escapar } from '../ui/formato.js';
import { abrirModal, ErrorFormulario, numero, hoyIso } from '../ui/modal.js';
import { crearBuscador } from '../ui/buscador.js';
import { kpi, fechaHora, paginacion, abrirCajon, dato, abrirPdf } from '../ui/comun.js';

const CANAL = { MOSTRADOR: 'Mostrador', TELEFONO: 'Teléfono', WHATSAPP: 'WhatsApp' };
const PAGO = { CONTADO: 'Contado', TRANSFERENCIA: 'Transferencia', CREDITO: 'Crédito' };
const ESTADO = { REGISTRADA: 'Registrada', DESPACHADA: 'Despachada', ANULADA: 'Anulada' };
const CLASE = { REGISTRADA: 'estado--pendiente', DESPACHADA: 'estado--aceptada', ANULADA: 'estado--vencida' };

const filtro = { desde: hoyIso(), hasta: hoyIso(), estado: '', tipoPago: '', q: '', pagina: 0 };
/** Texto del buscador de "Por vender" (cliente o N.º de pedido / cotización). */
let qConv = '';

/** Sin tildes y en minúsculas, para comparar al buscar. */
const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
let admin = false;

const opciones = (obj, actual = '') => Object.entries(obj).map(([v, t]) => `<option value="${v}" ${v === actual ? 'selected' : ''}>${t}</option>`).join('');

export function vistaVentas(area, _modulo, usuario) {
  admin = usuario?.rol === 'ADMINISTRADOR';
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Punto de venta</h1>
          <p class="modulo__sub">Registre ventas directas o de pedidos y cotizaciones. La venta descuenta el stock del Kardex.</p>
        </div>
        <button type="button" class="boton" id="pv-nueva">${icono('mas', 'ico ico--xs')} Nueva venta</button>
      </header>
      <div class="kpis aparece" style="--i:1" id="pv-kpis"></div>
      <section class="tarjeta aparece" style="--i:2" id="pv-conv"></section>
      <section class="tarjeta aparece" style="--i:3">
        <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo">Historial de ventas</h2></div></header>
        <div class="filtros filtros--kardex">
          <label class="etq-campo">Desde<input type="date" id="pv-desde" value="${filtro.desde}" max="${hoyIso()}" /></label>
          <label class="etq-campo">Hasta<input type="date" id="pv-hasta" value="${filtro.hasta}" max="${hoyIso()}" /></label>
          <label class="etq-campo">Pago<select class="filtros__select" id="pv-pago"><option value="">Todos</option>${opciones(PAGO, filtro.tipoPago)}</select></label>
          <label class="etq-campo">Estado<select class="filtros__select" id="pv-estado"><option value="">Todos</option>${opciones(ESTADO, filtro.estado)}</select></label>
          <input type="search" class="filtros__buscar" id="pv-q" placeholder="Buscar por N.º, cliente o documento…" aria-label="Buscar venta" value="${escapar(filtro.q)}" />
        </div>
        <div id="pv-tabla"></div>
      </section>
      <div id="pv-capa"></div>
    </section>`;

  area.querySelector('#pv-nueva').addEventListener('click', () => nuevaVenta(area));
  const cambio = (campo, valor) => {
    filtro[campo] = valor;
    filtro.pagina = 0;
    cargarVentas(area);
  };
  area.querySelector('#pv-desde').addEventListener('change', (e) => cambio('desde', e.target.value || hoyIso()));
  area.querySelector('#pv-hasta').addEventListener('change', (e) => cambio('hasta', e.target.value || hoyIso()));
  area.querySelector('#pv-pago').addEventListener('change', (e) => cambio('tipoPago', e.target.value));
  area.querySelector('#pv-estado').addEventListener('change', (e) => cambio('estado', e.target.value));
  let t;
  area.querySelector('#pv-q').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => cambio('q', e.target.value), 250);
  });
  recargar(area);
}

function recargar(area) {
  cargarConvertibles(area);
  cargarVentas(area);
}

/* ---------- pedidos y cotizaciones por vender ---------- */

async function cargarConvertibles(area) {
  const cont = area.querySelector('#pv-conv');
  let lista;
  try {
    lista = await api.get('/ventas/convertibles');
  } catch (e) {
    cont.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  const pedidos = lista.filter((c) => c.origen === 'PEDIDO');
  const cotizaciones = lista.filter((c) => c.origen === 'COTIZACION');
  const item = (c) => `
    <li class="por-despachar__item">
      <div>
        <strong>${escapar(c.cliente)}</strong>
        <small class="suave bloque"><span class="mono">${escapar(c.nro)}</span>${c.tipo === 'VIGUETAS' ? ' · Viguetas' : ''} · ${bs(c.total)}${
          c.origen === 'PEDIDO' ? (Number(c.saldo) > 0 ? ` · <span class="texto-peligro">saldo ${bs(c.saldo)}</span>` : ' · pagado') : ''
        }</small>
        <small class="suave bloque">${c.origen === 'PEDIDO' ? 'Validado' : 'Cotizado'} ${fechaCorta(c.fecha)}${
          c.origen === 'PEDIDO' && Number(c.saldo) > 0 && !c.creditoDisponible ? ' · cobre el saldo en Pedidos antes de vender' : ''
        }</small>
      </div>
      <button type="button" class="boton boton--sm" data-convertir="${c.origen}:${c.id}">${icono('ventas', 'ico ico--xs')} Vender</button>
    </li>`;
  cont.innerHTML = `
    <header class="tarjeta__cab">
      <div>
        <h2 class="tarjeta__titulo">Por vender</h2>
        <p class="tarjeta__sub">${pedidos.length ? `${pedidos.length} ${pedidos.length === 1 ? 'pedido validado' : 'pedidos validados'} sin venta` : 'No hay pedidos validados pendientes de venta'}${cotizaciones.length ? ` · ${cotizaciones.length} cotizaciones vigentes` : ''}</p>
      </div>
      ${pedidos.length ? `<span class="insignia insignia--alerta">${pedidos.length}</span>` : ''}
    </header>
    ${
      lista.length
        ? `<div class="filtros"><input type="search" class="filtros__buscar" id="pv-conv-q" placeholder="Buscar por cliente o N.º de pedido / cotización…" aria-label="Buscar pedido o cotización por vender" value="${escapar(qConv)}" /></div>`
        : ''
    }
    <div id="pv-conv-lista"></div>`;

  const pintarLista = () => {
    const q = normalizar(qConv.trim());
    const coincide = (c) => !q || normalizar(`${c.cliente} ${c.nro}`).includes(q);
    const ped = pedidos.filter(coincide);
    const cot = cotizaciones.filter(coincide);
    const zona = cont.querySelector('#pv-conv-lista');
    zona.innerHTML = `
      ${ped.length ? `<ul class="por-despachar">${ped.map(item).join('')}</ul>` : ''}
      ${
        cot.length
          ? `<details class="pv-cotizaciones" ${q ? 'open' : ''}><summary>Cotizaciones vigentes sin pedido (${cot.length})</summary><ul class="por-despachar">${cot.map(item).join('')}</ul></details>`
          : ''
      }
      ${q && !ped.length && !cot.length ? `<p class="suave celda-vacia">Ningún pedido ni cotización coincide con «${escapar(qConv.trim())}».</p>` : ''}`;
    zona.querySelectorAll('[data-convertir]').forEach((b) =>
      b.addEventListener('click', () => {
        const [origen, id] = b.dataset.convertir.split(':');
        convertir(area, lista.find((c) => c.origen === origen && String(c.id) === id));
      }),
    );
  };
  cont.querySelector('#pv-conv-q')?.addEventListener('input', (e) => {
    qConv = e.target.value;
    pintarLista();
  });
  pintarLista();
}

function convertir(area, c) {
  const esPedido = c.origen === 'PEDIDO';
  const credito = esPedido && Number(c.saldo) > 0;
  abrirModal(area.querySelector('#pv-capa'), {
    titulo: `Vender ${esPedido ? 'pedido' : 'cotización'} ${c.nro}`,
    boton: 'Registrar venta',
    cuerpo: `
      <p class="nota-campo"><strong>${escapar(c.cliente)}</strong> · total ${bs(c.total)}</p>
      ${
        esPedido
          ? `<p class="nota-campo">${credito ? `El saldo de <strong>${bs(c.saldo)}</strong> quedará como cuenta por cobrar (crédito).` : 'El pedido está pagado: la venta se registra al contado.'}</p>`
          : ''
      }
      <div class="rejilla-transporte">
        <label>Canal<select name="canal">${opciones(CANAL)}</select></label>
        ${esPedido ? '' : `<label>Forma de pago<select name="tipoPago">${opciones(PAGO)}</select></label>`}
      </div>
      <p class="nota-campo">Se descontará el stock con los precios del documento.</p>`,
    enviar: async (d) => {
      const ruta = esPedido ? `/ventas/desde-pedido/${c.id}` : `/ventas/desde-cotizacion/${c.id}`;
      const v = await api.post(ruta, d);
      notificar(`Venta ${v.venta.nro} registrada por ${bs(v.venta.total)}`);
      recargar(area);
      setTimeout(() => verVenta(area, v.venta.id), 50);
    },
  });
}

/* ---------- nueva venta directa ---------- */

function nuevaVenta(area) {
  const st = { cliente: null, ficha: null, lineas: [] };
  const { form } = abrirModal(area.querySelector('#pv-capa'), {
    titulo: 'Nueva venta',
    boton: 'Registrar venta',
    ancha: true,
    cuerpo: `
      <fieldset class="grupo-campos">
        <legend>Cliente (opcional)</legend>
        <div id="pv-cliente"></div>
        <p class="nota-campo" id="pv-credito">Sin cliente se registra como cliente eventual al contado.</p>
      </fieldset>
      <fieldset class="grupo-campos">
        <legend>Productos</legend>
        <div id="pv-buscar"></div>
        <div id="pv-lineas"></div>
      </fieldset>
      <div class="rejilla-transporte">
        <label>Canal<select name="canal">${opciones(CANAL)}</select></label>
        <label>Forma de pago<select name="tipoPago" id="pv-tipo">${opciones(PAGO)}</select></label>
        <label>Descuento (Bs)<input name="descuento" inputmode="decimal" placeholder="0,00" id="pv-desc" /></label>
        <label>Observación<input name="observacion" maxlength="200" placeholder="Opcional" /></label>
      </div>
      <dl class="pv-totales" id="pv-totales"></dl>`,
    enviar: async (d) => {
      if (!st.lineas.length) throw new ErrorFormulario('Agregue al menos un producto.');
      for (const l of st.lineas) {
        if (!(l.cantidad > 0)) throw new ErrorFormulario(`Indique la cantidad de ${l.nombre}.`);
        if (l.cantidad > Number(l.stock)) throw new ErrorFormulario(`Stock insuficiente de ${l.nombre}: disponible ${cantidad(l.stock)}.`);
      }
      const descuento = numero(d.descuento) ?? 0;
      if (Number.isNaN(descuento) || descuento < 0) throw new ErrorFormulario('El descuento no es válido.');
      if (d.tipoPago === 'CREDITO' && !st.cliente) throw new ErrorFormulario('La venta a crédito requiere un cliente.');
      const v = await api.post('/ventas', {
        idCliente: st.cliente?.id ?? null,
        canal: d.canal,
        tipoPago: d.tipoPago,
        descuento,
        observacion: d.observacion?.trim() || null,
        items: st.lineas.map((l) => ({ idProducto: l.id, cantidad: l.cantidad })),
      });
      notificar(`Venta ${v.venta.nro} registrada por ${bs(v.venta.total)}`);
      recargar(area);
      setTimeout(() => verVenta(area, v.venta.id), 50);
    },
  });

  const subtotal = () => st.lineas.reduce((s, l) => s + Math.round(l.precio * (l.cantidad || 0) * 100) / 100, 0);
  const totales = () => {
    const sub = subtotal();
    const desc = Math.max(0, numero(form.querySelector('#pv-desc').value) || 0);
    form.querySelector('#pv-totales').innerHTML = `
      <div><dt>Subtotal</dt><dd>${bs(sub)}</dd></div>
      ${desc ? `<div><dt>Descuento</dt><dd>− ${bs(desc)}</dd></div>` : ''}
      <div class="pv-totales__total"><dt>Total</dt><dd>${bs(Math.max(0, sub - desc))}</dd></div>`;
  };
  const pintarLineas = () => {
    const cont = form.querySelector('#pv-lineas');
    if (!st.lineas.length) {
      cont.innerHTML = '<p class="nota-campo">Busque y agregue productos.</p>';
      totales();
      return;
    }
    cont.innerHTML = `
      <table class="tabla tabla--pv">
        <thead><tr><th scope="col">Producto</th><th scope="col" class="num">Precio</th><th scope="col" class="num">Cantidad</th><th scope="col" class="num">Subtotal</th><th scope="col"><span class="sr">Quitar</span></th></tr></thead>
        <tbody>
          ${st.lineas
            .map(
              (l, i) => `
            <tr>
              <td><strong>${escapar(l.nombre)}</strong><small class="suave bloque">${escapar(l.codigo)} · stock ${cantidad(l.stock)} ${escapar(l.unidad)}</small></td>
              <td class="num">${bs(l.precio)}</td>
              <td class="num"><input class="campo-num" data-cant="${i}" inputmode="decimal" value="${l.cantidad ?? ''}" aria-label="Cantidad de ${escapar(l.nombre)}" /></td>
              <td class="num" data-sub="${i}">${bs(l.precio * (l.cantidad || 0))}</td>
              <td><button type="button" class="icono-boton" data-quitar="${i}" aria-label="Quitar ${escapar(l.nombre)}">×</button></td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>`;
    cont.querySelectorAll('[data-cant]').forEach((inp) =>
      inp.addEventListener('input', () => {
        const l = st.lineas[Number(inp.dataset.cant)];
        l.cantidad = numero(inp.value);
        inp.classList.toggle('texto-peligro', l.cantidad > Number(l.stock));
        cont.querySelector(`[data-sub="${inp.dataset.cant}"]`).textContent = bs(l.precio * (l.cantidad || 0));
        totales();
      }),
    );
    cont.querySelectorAll('[data-quitar]').forEach((b) =>
      b.addEventListener('click', () => {
        st.lineas.splice(Number(b.dataset.quitar), 1);
        pintarLineas();
      }),
    );
    totales();
  };

  // Buscador simple (el selector con registro rápido usa un <form> y no puede ir dentro de la modal).
  const zonaCliente = form.querySelector('#pv-cliente');
  const nota = form.querySelector('#pv-credito');
  const pintarCliente = () => {
    if (!st.cliente) {
      nota.textContent = 'Sin cliente se registra como cliente eventual al contado.';
      crearBuscador(zonaCliente, {
        placeholder: 'Buscar cliente por nombre, CI/NIT o teléfono…',
        etiqueta: 'Buscar cliente',
        buscar: (q) => api.get(`/clientes?q=${encodeURIComponent(q)}&limite=10`),
        render: (c) => `<strong>${escapar(c.nombre)}</strong> <small class="suave">${c.tipoCliente === 'FIJO' ? 'Fijo' : 'Eventual'}${c.ciNit ? ` · ${escapar(c.ciNit)}` : ''}</small>`,
        alElegir: elegirCliente,
      });
      return;
    }
    zonaCliente.innerHTML = `
      <div class="cliente-elegido">
        <span class="cliente-elegido__avatar" aria-hidden="true">${escapar(st.cliente.nombre.charAt(0).toUpperCase())}</span>
        <div class="cliente-elegido__datos">
          <strong>${escapar(st.cliente.nombre)}</strong>
          <small>${st.cliente.tipoCliente === 'FIJO' ? 'Cliente fijo' : 'Cliente eventual'}${st.cliente.ciNit ? ` · CI/NIT ${escapar(st.cliente.ciNit)}` : ''}</small>
        </div>
        <button type="button" class="boton boton--sec boton--sm" data-cambiar>Cambiar</button>
      </div>`;
    zonaCliente.querySelector('[data-cambiar]').addEventListener('click', () => {
      st.cliente = null;
      st.ficha = null;
      pintarCliente();
    });
  };
  const elegirCliente = async (c) => {
    st.cliente = c;
    pintarCliente();
    try {
      const f = (st.ficha = await api.get(`/clientes/${c.id}`));
      nota.innerHTML = f.creditoHabilitado
        ? `Crédito habilitado: ${f.diasCredito} ${f.diasCredito === 1 ? 'día' : 'días'}${Number(f.limiteCredito) > 0 ? ` · límite ${bs(f.limiteCredito)}` : ''}${Number(f.saldoPendiente) > 0 ? ` · deuda actual <strong>${bs(f.saldoPendiente)}</strong>` : ''}`
        : 'Sin crédito: la venta debe ser al contado o por transferencia.';
    } catch {
      nota.textContent = '';
    }
  };
  pintarCliente();

  crearBuscador(form.querySelector('#pv-buscar'), {
    placeholder: 'Buscar producto por nombre o código…',
    etiqueta: 'Buscar producto',
    buscar: (q) => api.get(`/productos?q=${encodeURIComponent(q)}&limite=12`),
    render: (p) =>
      `<strong>${escapar(p.nombre)}</strong> <small class="suave">${escapar(p.codigo)} · ${bs(p.precioActualizado ?? p.precioVenta)} · stock ${cantidad(p.stockActual)} ${escapar(p.unidad)}</small>`,
    alElegir: (p) => {
      const ya = st.lineas.find((l) => l.id === p.id);
      if (ya) {
        ya.cantidad = (ya.cantidad || 0) + 1;
      } else if (Number(p.stockActual) <= 0) {
        notificar(`${p.nombre} no tiene stock`, 'error');
        return;
      } else {
        st.lineas.push({ id: p.id, codigo: p.codigo, nombre: p.nombre, unidad: p.unidad, stock: p.stockActual, precio: Number(p.precioActualizado ?? p.precioVenta), cantidad: 1 });
      }
      pintarLineas();
      form.querySelector(`[data-cant="${st.lineas.findIndex((l) => l.id === p.id)}"]`)?.select();
    },
  });
  form.querySelector('#pv-desc').addEventListener('input', totales);
  pintarLineas();
}

/* ---------- historial ---------- */

async function cargarVentas(area) {
  const cont = area.querySelector('#pv-tabla');
  cont.innerHTML = '<div class="es-cargando" style="padding:1rem 0"><span class="hueso"></span><span class="hueso"></span></div>';
  const qs = new URLSearchParams({ desde: filtro.desde, hasta: filtro.hasta, pagina: filtro.pagina, tamanio: 20 });
  if (filtro.estado) qs.set('estado', filtro.estado);
  if (filtro.tipoPago) qs.set('tipoPago', filtro.tipoPago);
  if (filtro.q.trim()) qs.set('q', filtro.q.trim());
  let r;
  try {
    r = await api.get(`/ventas?${qs}`);
  } catch (e) {
    cont.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  const s = r.resumen;
  const periodo = filtro.desde === filtro.hasta ? (filtro.desde === hoyIso() ? 'hoy' : fechaCorta(filtro.desde)) : `${fechaCorta(filtro.desde)} – ${fechaCorta(filtro.hasta)}`;
  area.querySelector('#pv-kpis').innerHTML =
    kpi(`Ventas ${periodo}`, s.cantidad, 'sin contar anuladas') +
    kpi('Total vendido', bs(s.total), periodo) +
    kpi('Contado y transferencia', bs(s.contado), s.credito > 0 ? `crédito ${bs(s.credito)}` : 'sin ventas a crédito') +
    (admin ? kpi('Utilidad bruta', bs(s.utilidad), s.total > 0 ? `margen ${((s.utilidad / s.total) * 100).toFixed(1)} %` : 'sin ventas') : kpi('Ventas a crédito', bs(s.credito), 'genera cuentas por cobrar'));
  const p = r.pagina;
  if (!p.contenido.length) {
    cont.innerHTML = '<div class="vacio"><p>No hay ventas con esos filtros.</p></div>';
    return;
  }
  cont.innerHTML = `
    <div class="tabla-env">
      <table class="tabla tabla--clic">
        <thead><tr>
          <th scope="col">Venta</th><th scope="col">Cliente</th><th scope="col">Canal y pago</th><th scope="col">Estado</th>
          <th scope="col" class="num">Total</th>${admin ? '<th scope="col" class="num">Utilidad</th>' : ''}
        </tr></thead>
        <tbody>
          ${p.contenido
            .map(
              (v) => `
            <tr data-ver="${v.id}" tabindex="0" aria-label="Ver venta ${escapar(v.nro)}">
              <th scope="row"><span class="mono">${escapar(v.nro)}</span><small class="suave bloque">${fechaHora(v.fecha)}</small></th>
              <td>${escapar(v.cliente)}${v.origen ? `<small class="suave bloque">${escapar(v.origen)}</small>` : ''}</td>
              <td>${CANAL[v.canal]}<small class="suave bloque">${PAGO[v.tipoPago]}${v.saldoCredito != null && Number(v.saldoCredito) > 0 ? ` · <span class="texto-peligro">saldo ${bs(v.saldoCredito)}</span>` : ''}</small></td>
              <td><span class="estado ${CLASE[v.estado]}">${ESTADO[v.estado]}</span><small class="suave bloque">${escapar(v.vendedor || '')}</small></td>
              <td class="num ${v.estado === 'ANULADA' ? 'suave tachado' : ''}">${bs(v.total)}</td>
              ${admin ? `<td class="num ${v.estado === 'ANULADA' ? 'suave tachado' : ''}">${bs(v.utilidad)}</td>` : ''}
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
  paginacion(cont, p, (n) => {
    filtro.pagina = n;
    cargarVentas(area);
  });
  cont.querySelectorAll('[data-ver]').forEach((tr) => {
    tr.addEventListener('click', () => verVenta(area, tr.dataset.ver));
    tr.addEventListener('keydown', (e) => e.key === 'Enter' && e.target === tr && verVenta(area, tr.dataset.ver));
  });
}

/* ---------- detalle ---------- */

async function verVenta(area, id) {
  let d;
  try {
    d = await api.get(`/ventas/${id}`);
  } catch (e) {
    notificar(e.message, 'error');
    return;
  }
  const v = d.venta;
  const anulable = admin && v.estado !== 'ANULADA';
  const { zona, cerrar } = abrirCajon(area.querySelector('#pv-capa'), {
    antetitulo: escapar(v.nro),
    titulo: `Venta ${bs(v.total)}`,
    sub: `${fechaHora(v.fecha)} · ${CANAL[v.canal]} · ${PAGO[v.tipoPago]}`,
    cuerpo: `
      <div class="cajon__estado"><span class="estado ${CLASE[v.estado]}">${ESTADO[v.estado]}</span>${v.vendedor ? `<span class="suave">Atendió ${escapar(v.vendedor)}</span>` : ''}</div>
      <section>
        <h3 class="cajon__sub">Cliente</h3>
        <dl class="ficha">
          ${dato('Nombre', escapar(v.cliente))}
          ${dato('CI / NIT', escapar(d.ciNit || ''))}
          ${dato('Teléfono', escapar(d.telefono || ''))}
          ${dato('Origen', escapar(v.origen || ''))}
          ${dato('Observación', escapar(d.observacion || ''))}
        </dl>
      </section>
      <section>
        <h3 class="cajon__sub">Productos</h3>
        ${
          d.lineas.length
            ? `<ul class="carga">${d.lineas
                .map(
                  (l) => `
              <li class="carga__item">
                <div><strong>${escapar(l.producto)}</strong><small class="suave bloque">${escapar(l.codigo)} · ${cantidad(l.cantidad)} ${escapar(l.unidad)} × ${bs(l.precioUnitario)}${admin && l.costoUnitario != null ? ` · costo ${bs(l.costoUnitario)}` : ''}</small></div>
                <span class="carga__cant">${bs(l.subtotal)}</span>
              </li>`,
                )
                .join('')}</ul>`
            : '<p class="nota-campo">Viguetas y complementos prefabricados del pedido (no son de stock).</p>'
        }
        <dl class="pv-totales">
          ${d.lineas.length ? `<div><dt>Subtotal</dt><dd>${bs(d.subtotal)}</dd></div>` : ''}
          ${Number(d.transporte) > 0 ? `<div><dt>Transporte</dt><dd>${bs(d.transporte)}</dd></div>` : ''}
          ${Number(d.descuento) > 0 ? `<div><dt>Descuento</dt><dd>− ${bs(d.descuento)}</dd></div>` : ''}
          <div class="pv-totales__total"><dt>Total</dt><dd>${bs(v.total)}</dd></div>
          ${admin ? `<div><dt>Costo</dt><dd>${bs(d.costoTotal)}</dd></div><div><dt>Utilidad</dt><dd>${bs(v.utilidad)}</dd></div>` : ''}
        </dl>
      </section>
      ${
        d.credito
          ? `<section><h3 class="cajon__sub">Cuenta por cobrar</h3><dl class="ficha">
              ${dato('Monto', bs(d.credito.montoTotal))}
              ${dato('Saldo', `<strong class="${Number(d.credito.saldo) > 0 ? 'texto-peligro' : 'texto-ok'}">${bs(d.credito.saldo)}</strong>`)}
              ${dato('Vence', fechaCorta(d.credito.fechaVencimiento))}
            </dl></section>`
          : ''
      }`,
    pie: `${anulable ? '<button type="button" class="boton boton--peligro-sec" id="pv-anular">Anular</button>' : ''}<button type="button" class="boton boton--sec" id="pv-pdf">Nota de venta (PDF)</button>`,
  });
  zona.querySelector('#pv-pdf').addEventListener('click', (e) => abrirPdf(`/ventas/${v.id}/pdf`, `nota-venta-${v.nro}.pdf`, e.currentTarget));
  zona.querySelector('#pv-anular')?.addEventListener('click', () => {
    cerrar();
    abrirModal(area.querySelector('#pv-capa'), {
      titulo: `Anular venta ${v.nro}`,
      boton: 'Anular venta',
      cuerpo: `
        <p class="nota-campo">La venta no se borra: queda como <strong>anulada</strong>, el stock vuelve al Kardex${d.credito ? ' y se elimina la cuenta por cobrar' : ''}.</p>
        <label>Motivo *<input name="motivo" maxlength="150" required placeholder="Ej. error en la cantidad" /></label>`,
      enviar: async (f) => {
        if (!f.motivo.trim()) throw new ErrorFormulario('Indique el motivo.');
        await api.patch(`/ventas/${v.id}/anular`, { motivo: f.motivo.trim() });
        notificar(`Venta ${v.nro} anulada`);
        recargar(area);
      },
    });
  });
}
