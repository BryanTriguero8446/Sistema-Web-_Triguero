// Cotizador (CU09, Tabla 46): cliente, productos por medida (m², ml o unidad),
// cálculo instantáneo de cantidades (RN-12), vigencia de 24 horas, guardado y PDF.
// Una cotización pendiente o vencida puede modificarse: conserva su número y sus
// precios se actualizan al costo promedio ponderado (RN-06).
// Incluye el historial de cotizaciones con cambio de estado.
import { api, descargar, sesion } from '../api/http.js';
import { crearBuscador } from '../ui/buscador.js';
import { notificar } from '../ui/notificacion.js';
import { icono } from '../ui/iconos.js';
import { bs, cantidad as fmtCant, escapar, fechaCorta } from '../ui/formato.js';
import { navegacion } from './navegacionCotizador.js';
import { abrirTransporte, pintarTramos, totalTransporte } from '../ui/transporte.js';

const MEDIDAS = { M2: 'm²', ML: 'ml', UNIDAD: 'unidad' };
const ESTADOS = {
  PENDIENTE: 'Pendiente',
  ACEPTADA: 'Aceptada',
  RECHAZADA: 'Rechazada',
  VENCIDA: 'Vencida',
  CONVERTIDA: 'Convertida',
};
const DIAS_VALIDEZ = 3;
const DIAS_VALIDEZ_MAX = 30;

/* ---------------- utilidades ---------------- */

const num = (v) => {
  const n = Number(String(v ?? '').trim().replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const isoLocal = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const sumarDias = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return isoLocal(d);
};
const decimal = (v, max = 4) =>
  new Intl.NumberFormat('es-BO', { maximumFractionDigits: max }).format(Number(v) || 0);
const fechaHora = (iso) =>
  new Intl.DateTimeFormat('es-BO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    .format(new Date(iso))
    .replace('.', '');

/** RN-12: cantidad = ⌈medida × rendimiento⌉ (se redondea a 6 decimales antes para evitar errores binarios). */
export function calcularCantidad(medida, rendimiento) {
  const bruto = Math.round(medida * rendimiento * 1e6) / 1e6;
  return { bruto, cantidad: Math.ceil(bruto) };
}

/** Al modificar, el precio es el actual según el costo promedio ponderado. */
const precioDe = (p) => (st.modificando && Number(p.precioActualizado) > 0 ? Number(p.precioActualizado) : Number(p.precioVenta));

let tarifasCache = null;
async function cargarTarifas() {
  if (!tarifasCache) tarifasCache = await api.get('/tarifas-transporte').catch(() => []);
  return tarifasCache;
}

/* ---------------- estado ---------------- */

function estadoInicial() {
  return {
    cliente: null,
    lineas: [],
    transporte: [],
    validez: sumarDias(DIAS_VALIDEZ),
    /** { id, nro } cuando se está modificando una cotización existente. */
    modificando: null,
    guardando: false,
    guardada: null,
  };
}

let st = estadoInicial();


/* ---------------- vista principal ---------------- */

export function vistaCotizador(area, _modulo, _usuario) {
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Cotizador</h1>
          <p class="modulo__sub">Calcule cantidades por m², metro lineal o unidad y entregue la cotización en PDF.</p>
        </div>
        <div class="modulo__acciones">
          <a class="boton boton--sec" href="#/cotizador/viguetas">${icono('kardex', 'ico ico--sm')} Cotización de Viguetas</a>
          <div class="segmentado" role="tablist" aria-label="Secciones del cotizador">
            <button role="tab" type="button" data-vista="nueva">Nueva cotización</button>
            <button role="tab" type="button" data-vista="historial">Historial</button>
          </div>
        </div>
      </header>
      <div id="cot-cuerpo"></div>
      <div id="cot-capa"></div>
    </section>`;

  const tabs = area.querySelectorAll('[data-vista]');
  const mostrar = (v) => {
    navegacion.vista = v;
    tabs.forEach((t) => {
      const sel = t.dataset.vista === v;
      t.setAttribute('aria-selected', String(sel));
      t.classList.toggle('es-activo', sel);
    });
    const cuerpo = area.querySelector('#cot-cuerpo');
    if (v === 'nueva') pintarNueva(cuerpo, mostrar);
    else pintarHistorial(cuerpo, mostrar);
  };
  tabs.forEach((t) => t.addEventListener('click', () => mostrar(t.dataset.vista)));
  mostrar(navegacion.vista);
}

/* ================================================================
   NUEVA COTIZACIÓN
   ================================================================ */

function pintarNueva(cuerpo, mostrar) {
  if (st.guardada) {
    pintarGuardada(cuerpo, mostrar);
    return;
  }
  cuerpo.innerHTML = `
    ${
      st.modificando
        ? `<div class="aviso aviso--modificar aparece" role="status">
            <span>${icono('editar', 'ico ico--sm')} Modificando <strong>${escapar(st.modificando.nro)}</strong>. Los precios se actualizan al costo promedio ponderado vigente y la cotización se emite de nuevo por 24 horas.</span>
            <button type="button" class="boton boton--sec boton--sm" id="btn-cancelar-mod">Cancelar</button>
          </div>`
        : ''
    }
    <div class="cotizador">
      <div class="cotizador__principal">
        <section class="tarjeta aparece" style="--i:1">
          <header class="tarjeta__cab">
            <div>
              <h2 class="tarjeta__titulo"><span class="paso">1</span>Cliente</h2>
              <p class="tarjeta__sub">Opcional para consultas de mostrador.</p>
            </div>
          </header>
          <div id="zona-cliente"></div>
        </section>

        <section class="tarjeta aparece" style="--i:2">
          <header class="tarjeta__cab">
            <div>
              <h2 class="tarjeta__titulo"><span class="paso">2</span>Productos</h2>
              <p class="tarjeta__sub">Busque por nombre, código o marca. Las cantidades se calculan al instante.</p>
            </div>
          </header>
          <div id="buscar-producto"></div>
          <div id="lineas" class="lineas"></div>
        </section>

        <section class="tarjeta aparece" style="--i:3">
          <header class="tarjeta__cab">
            <div>
              <h2 class="tarjeta__titulo"><span class="paso">3</span>Transporte</h2>
              <p class="tarjeta__sub">Opcional. Se suma al total de la cotización.</p>
            </div>
            <button type="button" class="boton boton--sm" id="btn-transporte">${icono('compras', 'ico ico--sm')} Agregar a cotización transporte</button>
          </header>
          <ul class="tramos tramos--sin-margen" id="tramos"></ul>
        </section>
      </div>

      <aside class="cotizador__resumen">
        <section class="tarjeta resumen aparece" style="--i:3" aria-labelledby="titulo-resumen">
          <h2 class="tarjeta__titulo" id="titulo-resumen">Resumen</h2>
          <dl class="resumen__datos">
            <div><dt>Cliente</dt><dd id="res-cliente">Consulta de mostrador</dd></div>
            <div><dt>Productos</dt><dd id="res-items">0</dd></div>
            <div><dt>Subtotal productos</dt><dd id="res-subtotal">${bs(0)}</dd></div>
            <div class="es-gasto"><dt>Transporte</dt><dd id="res-transporte">${bs(0)}</dd></div>
          </dl>
          <p class="resumen__vigencia">${icono('alerta', 'ico ico--xs')} Vigencia de 24 horas desde que se guarda (por la variación del tipo de cambio).</p>
          <div class="resumen__total">
            <span>Total</span>
            <strong id="res-total">${bs(0)}</strong>
          </div>
          <button type="button" class="boton boton--bloque" id="btn-guardar" disabled>${st.modificando ? 'Guardar cambios' : 'Guardar cotización'}</button>
          <p class="resumen__nota" id="res-nota">Agregue al menos un producto.</p>
        </section>
      </aside>
    </div>`;

  pintarCliente(cuerpo);
  crearBuscador(cuerpo.querySelector('#buscar-producto'), {
    placeholder: 'Buscar producto… (ej. estuco, fierro 12, CEM-IP30)',
    etiqueta: 'Buscar producto',
    buscar: (q) => api.get(`/productos?q=${encodeURIComponent(q)}&limite=12`),
    render: (p) => `
      <div class="opcion">
        <div class="opcion__texto">
          <strong>${escapar(p.nombre)}</strong>
          <small>${escapar(p.codigo)}${p.marca ? ` · ${escapar(p.marca)}` : ''} · Stock ${fmtCant(p.stockActual)} ${escapar(p.unidad)}</small>
        </div>
        <div class="opcion__der">
          ${p.rendimiento ? `<span class="etiqueta">por ${MEDIDAS[p.tipoMedida]}</span>` : ''}
          <span class="opcion__precio">${bs(precioDe(p))}</span>
        </div>
      </div>`,
    vacio: 'No hay productos que coincidan.',
    alElegir: (p) => agregarLinea(cuerpo, p),
  });

  cuerpo.querySelector('#btn-cancelar-mod')?.addEventListener('click', () => {
    st = estadoInicial();
    mostrar('historial');
  });
  cuerpo.querySelector('#btn-guardar').addEventListener('click', () => guardar(cuerpo, mostrar));
  cuerpo.querySelector('#btn-transporte').addEventListener('click', async () =>
    abrirTransporte(document.querySelector('#cot-capa'), {
      tarifas: await cargarTarifas(),
      esAdmin: sesion.usuario?.rol === 'ADMINISTRADOR',
      volverA: cuerpo.querySelector('#btn-transporte'),
      alAgregar: (tramo) => {
        st.transporte.push(tramo);
        pintarTramosCot(cuerpo);
        notificar('Transporte agregado a la cotización');
      },
    }),
  );
  pintarTramosCot(cuerpo);

  pintarLineas(cuerpo);
}

/* ---------------- cliente ---------------- */

function pintarCliente(cuerpo) {
  const zona = cuerpo.querySelector('#zona-cliente');
  if (st.cliente) {
    const c = st.cliente;
    zona.innerHTML = `
      <div class="cliente-elegido">
        <span class="cliente-elegido__avatar" aria-hidden="true">${escapar(c.nombre.charAt(0).toUpperCase())}</span>
        <div class="cliente-elegido__datos">
          <strong>${escapar(c.nombre)}</strong>
          <small>${c.tipoCliente === 'FIJO' ? 'Cliente fijo' : 'Cliente eventual'}${c.ciNit ? ` · CI/NIT ${escapar(c.ciNit)}` : ''}${c.telefono ? ` · ${escapar(c.telefono)}` : ''}</small>
        </div>
        <button type="button" class="boton boton--sec boton--sm" id="btn-cambiar-cliente">Cambiar</button>
      </div>`;
    zona.querySelector('#btn-cambiar-cliente').addEventListener('click', () => {
      st.cliente = null;
      pintarCliente(cuerpo);
      actualizarResumen(cuerpo);
    });
    actualizarResumen(cuerpo);
    return;
  }

  zona.innerHTML = `
    <div id="buscar-cliente"></div>
    <button type="button" class="enlace enlace--boton" id="btn-nuevo-cliente">${icono('mas', 'ico ico--xs')} Registrar cliente nuevo</button>
    <form id="form-cliente" class="form-cliente" hidden novalidate>
      <div class="rejilla-form">
        <label>Nombre o razón social *<input name="nombre" maxlength="120" required /></label>
        <label>CI / NIT<input name="ciNit" maxlength="20" /></label>
        <label>Teléfono / WhatsApp<input name="telefono" maxlength="20" inputmode="tel" /></label>
      </div>
      <p class="error" id="err-cliente" role="alert" hidden></p>
      <div class="form-cliente__acciones">
        <button type="button" class="boton boton--sec boton--sm" id="btn-cancelar-cliente">Cancelar</button>
        <button type="submit" class="boton boton--sm">Registrar y usar</button>
      </div>
    </form>`;

  const elegir = (c) => {
    st.cliente = c;
    pintarCliente(cuerpo);
  };
  crearBuscador(zona.querySelector('#buscar-cliente'), {
    placeholder: 'Buscar cliente por nombre, CI/NIT o teléfono…',
    etiqueta: 'Buscar cliente',
    buscar: (q) => api.get(`/clientes?q=${encodeURIComponent(q)}&limite=10`),
    render: (c) => `
      <div class="opcion">
        <div class="opcion__texto">
          <strong>${escapar(c.nombre)}</strong>
          <small>${c.ciNit ? `CI/NIT ${escapar(c.ciNit)}` : 'Sin CI/NIT'}${c.telefono ? ` · ${escapar(c.telefono)}` : ''}</small>
        </div>
        <span class="etiqueta ${c.tipoCliente === 'FIJO' ? 'etiqueta--fijo' : ''}">${c.tipoCliente === 'FIJO' ? 'Fijo' : 'Eventual'}</span>
      </div>`,
    vacio: 'No se encontró el cliente. Puede registrarlo.',
    alElegir: elegir,
  });

  const form = zona.querySelector('#form-cliente');
  const err = zona.querySelector('#err-cliente');
  zona.querySelector('#btn-nuevo-cliente').addEventListener('click', () => {
    form.hidden = false;
    form.querySelector('[name="nombre"]').focus();
  });
  zona.querySelector('#btn-cancelar-cliente').addEventListener('click', () => {
    form.hidden = true;
    form.reset();
    err.hidden = true;
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    if (!d.nombre.trim()) {
      err.textContent = 'Ingrese el nombre del cliente.';
      err.hidden = false;
      return;
    }
    try {
      const c = await api.post('/clientes', d);
      notificar(`Cliente "${c.nombre}" registrado`);
      elegir(c);
    } catch (ex) {
      const campos = ex.detalle?.campos;
      err.textContent = campos ? Object.values(campos).join('. ') : ex.message;
      err.hidden = false;
    }
  });
}

/* ---------------- líneas ---------------- */

function agregarLinea(cuerpo, p) {
  const existe = st.lineas.find((l) => l.producto.id === p.id);
  if (existe) {
    notificar(`"${p.nombre}" ya está en la cotización`, 'info');
    enfocarLinea(cuerpo, existe.clave);
    return;
  }
  const clave = `${p.id}-${Date.now()}`;
  st.lineas.push({
    clave,
    producto: p,
    // Por defecto se vende por unidad; m² o ml quedan como opción si el producto tiene rendimiento.
    tipoMedida: 'UNIDAD',
    valor: '',
  });
  pintarLineas(cuerpo);
  enfocarLinea(cuerpo, clave);
}

function enfocarLinea(cuerpo, clave) {
  requestAnimationFrame(() => cuerpo.querySelector(`[data-clave="${clave}"] .linea__valor`)?.focus());
}

/** Calcula cantidad y subtotal de una línea con los datos actuales. */
function calcularLinea(l) {
  const v = num(l.valor);
  const p = l.producto;
  if (!(v > 0)) return { valido: false };
  if (l.tipoMedida === 'UNIDAD') {
    const cant = Math.round(v * 100) / 100;
    return { valido: true, cantidad: cant, subtotal: Math.round(cant * precioDe(p) * 100) / 100 };
  }
  const { bruto, cantidad } = calcularCantidad(v, Number(p.rendimiento));
  return { valido: true, bruto, cantidad, subtotal: Math.round(cantidad * precioDe(p) * 100) / 100 };
}

function pintarLineas(cuerpo) {
  const cont = cuerpo.querySelector('#lineas');
  if (!st.lineas.length) {
    cont.innerHTML = `
      <div class="vacio vacio--lineas">
        ${icono('productos')}
        <p>Aún no hay productos. Use el buscador para agregarlos.</p>
      </div>`;
    actualizarResumen(cuerpo);
    return;
  }

  cont.innerHTML = st.lineas
    .map((l) => {
      const p = l.producto;
      const opciones = ['UNIDAD'];
      if (p.rendimiento && p.tipoMedida) opciones.push(p.tipoMedida);
      const unidadTxt = l.tipoMedida === 'UNIDAD' ? escapar(p.unidad) : MEDIDAS[l.tipoMedida];
      return `
      <article class="linea aparece" data-clave="${l.clave}">
        <header class="linea__cab">
          <h3 class="linea__nombre">${escapar(p.nombre)}</h3>
          <span class="linea__ref">${escapar(p.codigo)} · ${bs(precioDe(p))} / ${escapar(p.unidad)}</span>
          <button type="button" class="linea__quitar" aria-label="Quitar ${escapar(p.nombre)}" title="Quitar">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
          </button>
        </header>
        <div class="linea__cuerpo">
          <div class="linea__izq">
            <div class="linea__entrada">
              ${
                opciones.length > 1
                  ? `<div class="seg-medida" role="radiogroup" aria-label="Vender por">
                      ${opciones
                        .map(
                          (o) =>
                            `<button type="button" role="radio" data-medida="${o}" aria-checked="${o === l.tipoMedida}" class="${o === l.tipoMedida ? 'es-activo' : ''}">${o === 'UNIDAD' ? escapar(p.unidad) : MEDIDAS[o]}</button>`,
                        )
                        .join('')}
                    </div>`
                  : `<span class="seg-medida seg-medida--fijo"><span class="es-activo">${escapar(p.unidad)}</span></span>`
              }
              <label class="campo-cant">
                <input class="linea__valor" type="text" inputmode="decimal" value="${escapar(l.valor)}" placeholder="0"
                       aria-label="${l.tipoMedida === 'UNIDAD' ? 'Cantidad' : 'Medida en ' + MEDIDAS[l.tipoMedida]} de ${escapar(p.nombre)}" />
                <span class="campo-cant__unidad">${unidadTxt}</span>
              </label>
            </div>
            <div class="linea__calculo" aria-live="polite"></div>
          </div>
          <div class="linea__total">
            <span class="linea__etq">Subtotal</span>
            <strong class="linea__subtotal">—</strong>
            <span class="linea__aviso"></span>
          </div>
        </div>
      </article>`;
    })
    .join('');

  cont.querySelectorAll('.linea').forEach((el) => {
    const l = st.lineas.find((x) => x.clave === el.dataset.clave);
    const input = el.querySelector('.linea__valor');
    input.addEventListener('input', () => {
      l.valor = input.value;
      refrescarLinea(el, l);
      actualizarResumen(cuerpo);
    });
    el.querySelectorAll('[data-medida]').forEach((b) =>
      b.addEventListener('click', () => {
        if (l.tipoMedida === b.dataset.medida) return;
        l.tipoMedida = b.dataset.medida;
        l.valor = '';
        pintarLineas(cuerpo);
        enfocarLinea(cuerpo, l.clave);
      }),
    );
    el.querySelector('.linea__quitar').addEventListener('click', () => {
      st.lineas = st.lineas.filter((x) => x.clave !== l.clave);
      pintarLineas(cuerpo);
    });
    refrescarLinea(el, l);
  });
  actualizarResumen(cuerpo);
}

function refrescarLinea(el, l) {
  const r = calcularLinea(l);
  const p = l.producto;
  const calc = el.querySelector('.linea__calculo');
  const sub = el.querySelector('.linea__subtotal');
  const aviso = el.querySelector('.linea__aviso');
  const porMedida = l.tipoMedida !== 'UNIDAD';
  el.classList.toggle('es-invalida', l.valor !== '' && !r.valido);
  aviso.innerHTML = '';

  if (!r.valido) {
    calc.innerHTML =
      l.valor === ''
        ? porMedida
          ? `<span class="suave">Rinde ${decimal(p.rendimiento)} ${escapar(p.unidad)} por ${MEDIDAS[l.tipoMedida]}</span>`
          : ''
        : '<span class="texto-error">Valor no válido</span>';
    sub.textContent = '—';
    return;
  }
  // Por medida se muestra la cantidad resultante y la fórmula (RN-12).
  calc.innerHTML = porMedida
    ? `<span class="cantidad-final">= ${fmtCant(r.cantidad)} ${escapar(p.unidad)}</span>
       <span class="formula">${decimal(num(l.valor), 2)} ${MEDIDAS[l.tipoMedida]} × ${decimal(p.rendimiento)} = ${decimal(r.bruto, 3)}${r.bruto !== r.cantidad ? ' → redondeado hacia arriba' : ''}</span>`
    : '';
  sub.textContent = bs(r.subtotal);
  if (r.cantidad > Number(p.stockActual)) {
    aviso.innerHTML = `<span class="chip-stock">${icono('alerta', 'ico ico--sm')} Stock actual: ${fmtCant(p.stockActual)}</span>`;
  }
}

/* ---------------- resumen y guardado ---------------- */

function totales() {
  let total = 0;
  let validas = 0;
  for (const l of st.lineas) {
    const r = calcularLinea(l);
    if (r.valido) {
      total += r.subtotal;
      validas++;
    }
  }
  const subtotal = Math.round(total * 100) / 100;
  const transporte = totalTransporte(st.transporte);
  return { subtotal, transporte, total: Math.round((subtotal + transporte) * 100) / 100, validas };
}

function pintarTramosCot(cuerpo) {
  const ul = cuerpo.querySelector('#tramos');
  if (!ul) return;
  pintarTramos(ul, st.transporte, (i) => {
    st.transporte.splice(i, 1);
    pintarTramosCot(cuerpo);
  });
  actualizarResumen(cuerpo);
}

function validar() {
  if (!st.lineas.length) return 'Agregue al menos un producto.';
  const inval = st.lineas.filter((l) => !calcularLinea(l).valido).length;
  if (inval) return inval === 1 ? 'Complete la medida o cantidad de 1 producto.' : `Complete la medida o cantidad de ${inval} productos.`;
  return null;
}

function actualizarResumen(cuerpo) {
  const { total, subtotal, transporte } = totales();
  const elTotal = cuerpo.querySelector('#res-total');
  if (!elTotal) return;
  elTotal.textContent = bs(total);
  cuerpo.querySelector('#res-subtotal').textContent = bs(subtotal);
  cuerpo.querySelector('#res-transporte').textContent = bs(transporte);
  cuerpo.querySelector('#res-items').textContent = String(st.lineas.length);
  cuerpo.querySelector('#res-cliente').textContent = st.cliente ? st.cliente.nombre : 'Consulta de mostrador';
  const error = validar();
  const btn = cuerpo.querySelector('#btn-guardar');
  btn.disabled = !!error || st.guardando;
  const nota = cuerpo.querySelector('#res-nota');
  nota.textContent = error || 'Los precios se toman del precio vigente al guardar.';
  nota.classList.toggle('es-listo', !error);
}

async function guardar(cuerpo, mostrar) {
  if (validar() || st.guardando) return;
  st.guardando = true;
  const btn = cuerpo.querySelector('#btn-guardar');
  btn.disabled = true;
  btn.textContent = 'Guardando…';
  const solicitud = {
    idCliente: st.cliente?.id ?? null,
    lineas: st.lineas.map((l) => {
      const v = num(l.valor);
      return l.tipoMedida === 'UNIDAD'
        ? { idProducto: l.producto.id, tipoMedida: 'UNIDAD', cantidad: Math.round(v * 100) / 100 }
        : { idProducto: l.producto.id, tipoMedida: l.tipoMedida, medida: Math.round(v * 100) / 100 };
    }),
    transporte: st.transporte,
  };
  try {
    const c = st.modificando
      ? await api.put(`/cotizaciones/${st.modificando.id}`, solicitud)
      : await api.post('/cotizaciones', solicitud);
    c.fueModificada = !!st.modificando;
    st.modificando = null;
    st.guardada = c;
    notificar(`Cotización ${c.nroCotizacion} guardada`);
    pintarNueva(cuerpo, mostrar);
  } catch (e) {
    notificar(e.message || 'No se pudo guardar la cotización', 'error', 6000);
    btn.textContent = st.modificando ? 'Guardar cambios' : 'Guardar cotización';
  } finally {
    st.guardando = false;
    actualizarResumen(cuerpo);
  }
}

function pintarGuardada(cuerpo, mostrar) {
  const c = st.guardada;
  cuerpo.innerHTML = `
    <section class="tarjeta exito aparece">
      <div class="exito__icono" aria-hidden="true">✓</div>
      <h2 class="exito__titulo">Cotización ${escapar(c.nroCotizacion)} ${c.fueModificada ? 'actualizada' : 'guardada'}</h2>
      <p class="exito__sub">
        ${c.cliente ? escapar(c.cliente.nombre) : 'Consulta de mostrador'} · ${c.lineas.length} ${c.lineas.length === 1 ? 'producto' : 'productos'} ·
        válida hasta el ${fechaHora(c.validaHasta)}
      </p>
      <p class="exito__total">${bs(c.total)}</p>
      <div class="exito__acciones">
        <button type="button" class="boton" id="btn-pdf">${icono('reportes', 'ico ico--sm')} Descargar PDF</button>
        <button type="button" class="boton boton--sec" id="btn-otra">${icono('mas', 'ico ico--sm')} Nueva cotización</button>
        ${c.cliente ? `<button type="button" class="boton boton--sec" id="btn-pedido">${icono('pedido', 'ico ico--sm')} Solicitar pedido</button>` : ''}
        <button type="button" class="boton boton--sec" id="btn-hist">Ver historial</button>
      </div>
      ${c.cliente ? '' : '<p class="exito__nota">Para solicitar un pedido, la cotización debe tener un cliente.</p>'}
    </section>`;
  cuerpo.querySelector('#btn-pdf').addEventListener('click', () => bajarPdf(c));
  cuerpo.querySelector('#btn-pedido')?.addEventListener('click', () => {
    st = estadoInicial();
    solicitarPedido(c);
  });
  cuerpo.querySelector('#btn-otra').addEventListener('click', () => {
    st = estadoInicial();
    pintarNueva(cuerpo, mostrar);
  });
  cuerpo.querySelector('#btn-hist').addEventListener('click', () => {
    st = estadoInicial();
    mostrar('historial');
  });
}

async function bajarPdf(c) {
  try {
    await descargar(`/cotizaciones/${c.id}/pdf`, `${c.nroCotizacion}.pdf`);
  } catch (e) {
    notificar(e.message || 'No se pudo generar el PDF', 'error');
  }
}

/* ================================================================
   HISTORIAL
   ================================================================ */

const filtro = { estado: '', tipo: '', q: '', pagina: 0 };
const TAM = 15;

function pintarHistorial(cuerpo, mostrar) {
  cuerpo.innerHTML = `
    <section class="tarjeta aparece">
      <div class="filtros">
        <input type="search" class="filtros__buscar" id="hist-q" placeholder="Buscar por número o cliente…"
               value="${escapar(filtro.q)}" aria-label="Buscar cotización" />
        <select class="filtros__tipo" id="hist-tipo" aria-label="Filtrar por tipo">
          <option value="">Todos los tipos</option>
          <option value="GENERAL" ${filtro.tipo === 'GENERAL' ? 'selected' : ''}>Por medidas</option>
          <option value="VIGUETAS" ${filtro.tipo === 'VIGUETAS' ? 'selected' : ''}>Viguetas</option>
        </select>
        <div class="chips" role="group" aria-label="Filtrar por estado">
          ${[['', 'Todas'], ...Object.entries(ESTADOS)]
            .map(
              ([v, t]) =>
                `<button type="button" class="chip ${filtro.estado === v ? 'es-activo' : ''}" data-estado="${v}" aria-pressed="${filtro.estado === v}">${t}</button>`,
            )
            .join('')}
        </div>
      </div>
      <div id="hist-tabla"></div>
    </section>
    <div id="hist-detalle"></div>`;

  cuerpo.querySelector('#hist-tipo').addEventListener('change', (e) => {
    filtro.tipo = e.target.value;
    filtro.pagina = 0;
    cargarHistorial(cuerpo, mostrar);
  });
  let t;
  cuerpo.querySelector('#hist-q').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => {
      filtro.q = e.target.value;
      filtro.pagina = 0;
      cargarHistorial(cuerpo, mostrar);
    }, 250);
  });
  cuerpo.querySelectorAll('[data-estado]').forEach((b) =>
    b.addEventListener('click', () => {
      filtro.estado = b.dataset.estado;
      filtro.pagina = 0;
      cuerpo.querySelectorAll('[data-estado]').forEach((x) => {
        const on = x === b;
        x.classList.toggle('es-activo', on);
        x.setAttribute('aria-pressed', String(on));
      });
      cargarHistorial(cuerpo, mostrar);
    }),
  );
  cargarHistorial(cuerpo, mostrar);
}

async function cargarHistorial(cuerpo, mostrar) {
  const cont = cuerpo.querySelector('#hist-tabla');
  cont.innerHTML = '<div class="es-cargando" style="padding:1rem 0"><span class="hueso"></span><span class="hueso"></span><span class="hueso hueso--sm"></span></div>';
  const qs = new URLSearchParams({ pagina: filtro.pagina, tamanio: TAM });
  if (filtro.estado) qs.set('estado', filtro.estado);
  if (filtro.tipo) qs.set('tipo', filtro.tipo);
  if (filtro.q.trim()) qs.set('q', filtro.q.trim());
  let r;
  try {
    r = await api.get(`/cotizaciones?${qs}`);
  } catch (e) {
    cont.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  if (!r.contenido.length) {
    cont.innerHTML = `
      <div class="vacio">
        <p>${filtro.estado || filtro.q || filtro.tipo ? 'No hay cotizaciones con esos filtros.' : 'Todavía no hay cotizaciones registradas.'}</p>
        ${filtro.estado || filtro.q ? '' : '<button type="button" class="boton boton--sm" id="hist-nueva">Crear la primera</button>'}
      </div>`;
    cont.querySelector('#hist-nueva')?.addEventListener('click', () => mostrar('nueva'));
    return;
  }
  const paginas = Math.ceil(r.total / TAM);
  cont.innerHTML = `
    <div class="tabla-env">
      <table class="tabla tabla--clic">
        <thead>
          <tr>
            <th scope="col">N.º</th>
            <th scope="col">Tipo</th>
            <th scope="col">Fecha</th>
            <th scope="col">Cliente</th>
            <th scope="col" class="num">Total</th>
            <th scope="col">Válida hasta</th>
            <th scope="col">Estado</th>
            <th scope="col"><span class="sr">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          ${r.contenido
            .map(
              (f) => `
            <tr data-id="${f.id}" tabindex="0" aria-label="Ver cotización ${f.nroCotizacion}">
              <th scope="row" class="mono">${escapar(f.nroCotizacion)}</th>
              <td><span class="etiqueta ${f.tipo === 'VIGUETAS' ? 'etiqueta--fijo' : ''}">${f.tipo === 'VIGUETAS' ? 'Viguetas' : 'Por medidas'}</span></td>
              <td class="suave">${fechaHora(f.fecha)}</td>
              <td>${f.cliente ? escapar(f.cliente) : '<span class="suave">Mostrador</span>'}</td>
              <td class="num"><strong>${bs(f.total)}</strong></td>
              <td class="suave">${f.estado === 'PENDIENTE' || f.estado === 'ACEPTADA' ? fechaHora(f.validaHasta) : '—'}</td>
              <td><span class="estado estado--${f.estado.toLowerCase()}">${ESTADOS[f.estado]}</span></td>
              <td class="acciones">
                <button type="button" class="icono-boton" data-pdf="${f.id}" data-nro="${escapar(f.nroCotizacion)}" aria-label="Descargar PDF de ${escapar(f.nroCotizacion)}" title="Descargar PDF">${icono('reportes', 'ico ico--sm')}</button>
              </td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>
    <footer class="paginacion">
      <span class="suave">${r.total} ${r.total === 1 ? 'cotización' : 'cotizaciones'}</span>
      ${
        paginas > 1
          ? `<div class="paginacion__botones">
              <button type="button" class="boton boton--sec boton--sm" id="pag-ant" ${filtro.pagina === 0 ? 'disabled' : ''}>Anterior</button>
              <span>${filtro.pagina + 1} / ${paginas}</span>
              <button type="button" class="boton boton--sec boton--sm" id="pag-sig" ${filtro.pagina + 1 >= paginas ? 'disabled' : ''}>Siguiente</button>
            </div>`
          : ''
      }
    </footer>`;

  cont.querySelector('#pag-ant')?.addEventListener('click', () => {
    filtro.pagina--;
    cargarHistorial(cuerpo, mostrar);
  });
  cont.querySelector('#pag-sig')?.addEventListener('click', () => {
    filtro.pagina++;
    cargarHistorial(cuerpo, mostrar);
  });
  cont.querySelectorAll('[data-pdf]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      bajarPdf({ id: b.dataset.pdf, nroCotizacion: b.dataset.nro });
    }),
  );
  cont.querySelectorAll('tbody tr').forEach((tr) => {
    const fila = r.contenido.find((x) => String(x.id) === tr.dataset.id);
    const abrir = () =>
      fila?.tipo === 'VIGUETAS'
        ? abrirDetalleVigueta(cuerpo, mostrar, tr.dataset.id, fila)
        : abrirDetalle(cuerpo, mostrar, tr.dataset.id, fila);
    tr.addEventListener('click', abrir);
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') abrir();
    });
  });
}

/* ---------------- detalle (panel lateral) ---------------- */

async function abrirDetalle(cuerpo, mostrar, id, fila) {
  const zona = cuerpo.querySelector('#hist-detalle');
  let c;
  try {
    c = await api.get(`/cotizaciones/${id}`);
  } catch (e) {
    notificar(e.message, 'error');
    return;
  }
  const medidaTxt = (l) =>
    l.tipoMedida === 'UNIDAD' ? '' : `<small>${decimal(l.medidaSolicitada, 2)} ${MEDIDAS[l.tipoMedida]}</small>`;
  const puedeRecotizar = c.estado === 'RECHAZADA';
  const puedeModificar = ['PENDIENTE', 'VENCIDA'].includes(c.estado);
  const puedePedido = ['PENDIENTE', 'ACEPTADA'].includes(c.estado) && c.cliente && !fila?.idPedido;

  zona.innerHTML = `
    <div class="cortina" data-cerrar></div>
    <aside class="cajon" role="dialog" aria-modal="true" aria-labelledby="cajon-titulo">
      <header class="cajon__cab">
        <div>
          <p class="suave mono">${escapar(c.nroCotizacion)}</p>
          <h2 id="cajon-titulo">${c.cliente ? escapar(c.cliente.nombre) : 'Consulta de mostrador'}</h2>
          <p class="suave">${fechaHora(c.fecha)} · ${escapar(c.vendedor)}</p>
        </div>
        <button type="button" class="icono-boton" data-cerrar aria-label="Cerrar">×</button>
      </header>
      <div class="cajon__cuerpo">
        <div class="cajon__estado">
          <span class="estado estado--${c.estado.toLowerCase()}">${ESTADOS[c.estado]}</span>
          <span class="suave">${['PENDIENTE', 'ACEPTADA'].includes(c.estado) ? `Válida hasta el ${fechaHora(c.validaHasta)}` : `Emitida el ${fechaHora(c.fecha)}`}</span>
        </div>
        <ul class="detalle-lineas">
          ${c.lineas
            .map(
              (l) => `
            <li>
              <div><strong>${escapar(l.producto)}</strong>${medidaTxt(l)}</div>
              <div class="num">${fmtCant(l.cantidad)} ${escapar(l.unidad)} × ${bs(l.precioUnitario)}</div>
              <div class="num"><strong>${bs(l.subtotal)}</strong></div>
            </li>`,
            )
            .join('')}
        </ul>
        ${
          Number(c.costoTransporte) > 0
            ? `<dl class="resumen__datos">
                <div><dt>Subtotal productos</dt><dd>${bs(c.subtotalProductos)}</dd></div>
                ${c.transporte
                  .map((t) => `<div class="es-gasto"><dt>Transporte${t.descripcion ? ` · ${escapar(t.descripcion)}` : ''}</dt><dd>${bs(t.monto)}</dd></div>`)
                  .join('')}
              </dl>`
            : ''
        }
        <div class="resumen__total"><span>Total</span><strong>${bs(c.total)}</strong></div>
        ${c.estado === 'VENCIDA' ? '<p class="aviso">Cotización vencida (más de 24 horas). Use <strong>Modificar</strong> para reactivarla con los precios actuales.</p>' : ''}
      </div>
      <footer class="cajon__pie">
        <button type="button" class="boton boton--sec" id="det-pdf">${icono('reportes', 'ico ico--sm')} PDF</button>
        ${puedeRecotizar ? '<button type="button" class="boton boton--sec" id="det-recotizar">Recotizar</button>' : ''}
        ${puedeModificar ? `<button type="button" class="boton boton--sec" id="det-modificar">${icono('editar', 'ico ico--sm')} Modificar</button>` : ''}
        ${puedePedido ? `<button type="button" class="boton boton--sec" id="det-pedido">${icono('pedido', 'ico ico--sm')} Solicitar pedido</button>` : ''}
        ${fila?.idPedido ? '<a class="boton boton--sec" href="#/pedidos">Ver pedido</a>' : ''}
        ${
          c.estado === 'PENDIENTE'
            ? `<button type="button" class="boton boton--peligro-sec" id="det-rechazar">Rechazada</button>
               <button type="button" class="boton" id="det-aceptar">Aceptada</button>`
            : ''
        }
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
  zona.querySelector('#det-pdf').addEventListener('click', () => bajarPdf(c));

  const cambiar = async (estado) => {
    try {
      await api.patch(`/cotizaciones/${c.id}/estado`, { estado });
      notificar(`${c.nroCotizacion} marcada como ${ESTADOS[estado].toLowerCase()}`);
      cerrar();
      cargarHistorial(cuerpo, mostrar);
    } catch (e) {
      notificar(e.message, 'error', 6000);
    }
  };
  zona.querySelector('#det-aceptar')?.addEventListener('click', () => cambiar('ACEPTADA'));
  zona.querySelector('#det-rechazar')?.addEventListener('click', () => cambiar('RECHAZADA'));
  zona.querySelector('#det-recotizar')?.addEventListener('click', () => recotizar(c, mostrar, cerrar));
  zona.querySelector('#det-modificar')?.addEventListener('click', () => recotizar(c, mostrar, cerrar, true));
  zona.querySelector('#det-pedido')?.addEventListener('click', () => {
    cerrar();
    solicitarPedido(c);
  });
}

/** Crea la solicitud de pedido desde la cotización y abre el módulo de pedidos. */
async function solicitarPedido(c) {
  try {
    const p = await api.post('/pedidos', { idCotizacion: c.id });
    notificar(`Pedido ${p.pedido.nroPedido} solicitado`);
    navegacion.pedidoAbrir = p.pedido.id;
    window.location.hash = '#/pedidos';
  } catch (e) {
    notificar(e.message, 'error', 6000);
  }
}

/**
 * Recotizar: copia las líneas a una cotización nueva.
 * Modificar: edita la misma cotización (pendiente o vencida); al guardar se
 * actualizan los precios al costo promedio ponderado.
 */
async function recotizar(c, mostrar, cerrar, modificar = false) {
  try {
    const productos = await Promise.all(
      c.lineas.map((l) => api.get(`/productos?q=${encodeURIComponent(l.codigo)}&limite=5`)),
    );
    st = estadoInicial();
    if (modificar) st.modificando = { id: c.id, nro: c.nroCotizacion };
    st.cliente = c.cliente;
    st.transporte = (c.transporte || []).map((t) => ({ ...t }));
    c.lineas.forEach((l, i) => {
      const p = productos[i].find((x) => x.id === l.idProducto);
      if (!p) return;
      // Si el producto ya no tiene rendimiento para esa medida, se cotiza por unidad.
      const porMedida = l.tipoMedida !== 'UNIDAD' && p.rendimiento && p.tipoMedida === l.tipoMedida;
      st.lineas.push({
        clave: `${p.id}-${Date.now()}-${i}`,
        producto: p,
        tipoMedida: porMedida ? l.tipoMedida : 'UNIDAD',
        valor: String(porMedida ? l.medidaSolicitada : l.cantidad).replace('.', ','),
      });
    });
    cerrar();
    mostrar('nueva');
    notificar(modificar ? 'Precios actualizados al costo promedio ponderado' : 'Líneas copiadas con los precios vigentes', 'info');
  } catch (e) {
    notificar(e.message, 'error');
  }
}

/* ---------------- detalle de cotización de viguetas ---------------- */

const TIPO_ITEM = { VIGUETA: 'Vigueta', PLASTOFORMO: 'Plastoformo', CASETON: 'Casetón' };

async function abrirDetalleVigueta(cuerpo, mostrar, id, fila) {
  const zona = cuerpo.querySelector('#hist-detalle');
  let c;
  try {
    c = await api.get(`/cotizaciones/viguetas/${id}`);
  } catch (e) {
    notificar(e.message, 'error');
    return;
  }
  const k = c.calculo;
  const admin = k.ganancia !== null && k.ganancia !== undefined;
  const desc = (it) =>
    it.tipo === 'VIGUETA'
      ? `${fmtCant(it.cantidad)} × ${decimal(it.medida, 2)} m · ${escapar(it.serie)}`
      : `${fmtCant(it.cantidad)} u · ${it.complemento ? `${escapar(it.complemento)} · ` : ''}${decimal(it.alto, 3)} × ${decimal(it.ancho, 3)} × ${decimal(it.largo, 3)} m`;
  const gasto = (t, v) => (Number(v) > 0 ? `<div><dt>${t}</dt><dd>${bs(v)}</dd></div>` : '');

  zona.innerHTML = `
    <div class="cortina" data-cerrar></div>
    <aside class="cajon" role="dialog" aria-modal="true" aria-labelledby="cajon-titulo">
      <header class="cajon__cab">
        <div>
          <p class="suave mono">${escapar(c.nroCotizacion)} · Viguetas</p>
          <h2 id="cajon-titulo">${c.cliente ? escapar(c.cliente.nombre) : 'Sin cliente'}</h2>
          <p class="suave">${fechaHora(c.fecha)} · ${escapar(c.vendedor)}${c.empresaVigueta ? ` · ${escapar(c.empresaVigueta)}` : ''}</p>
        </div>
        <button type="button" class="icono-boton" data-cerrar aria-label="Cerrar">×</button>
      </header>
      <div class="cajon__cuerpo">
        <div class="cajon__estado">
          <span class="estado estado--${c.estado.toLowerCase()}">${ESTADOS[c.estado]}</span>
          <span class="suave">${['PENDIENTE', 'ACEPTADA'].includes(c.estado) ? `Válida hasta el ${fechaHora(c.validaHasta)}` : `Emitida el ${fechaHora(c.fecha)}`}</span>
        </div>
        <ul class="detalle-lineas">
          ${k.items
            .map(
              (it) => `
            <li>
              <div><strong>${TIPO_ITEM[it.tipo]}</strong><small>${desc(it)}</small></div>
              <div class="num">Lista ${bs(it.subtotalLista)} + ${bs(it.incremento)}</div>
              <div class="num"><strong>${bs(it.subtotalFinal)}</strong></div>
            </li>`,
            )
            .join('')}
        </ul>
        <dl class="resumen__datos">
          <div><dt>Precio de lista</dt><dd>${bs(k.precioLista)}</dd></div>
          ${gasto('Transporte', k.costoTransporte)}
          ${gasto(`Overoles (${k.cantidadOveroles})`, k.costoOveroles)}
          ${gasto('Grúa', k.costoGrua)}
          ${gasto('Otros', k.otrosGastos)}
        </dl>
        <div class="resumen__total"><span>Precio final</span><strong>${bs(k.precioFinal)}</strong></div>
        ${
          admin
            ? `<dl class="resumen__datos resumen__interno">
                <div><dt>A cancelar a fábrica</dt><dd>${bs(k.precioFabrica)}</dd></div>
                <div><dt>Adelanto sugerido</dt><dd>${bs(k.adelantoFabrica)}</dd></div>
                <div class="es-ganancia"><dt>Ganancia estimada</dt><dd>${bs(k.ganancia)}</dd></div>
              </dl>`
            : ''
        }
        ${c.observacion ? `<p class="suave">Obs.: ${escapar(c.observacion)}</p>` : ''}
      </div>
      <footer class="cajon__pie">
        <button type="button" class="boton boton--sec" id="det-pdf">${icono('reportes', 'ico ico--sm')} PDF</button>
        ${['PENDIENTE', 'VENCIDA'].includes(c.estado)
          ? `<button type="button" class="boton boton--sec" id="det-modificar">${icono('editar', 'ico ico--sm')} Modificar</button>`
          : '<button type="button" class="boton boton--sec" id="det-recotizar">Recotizar</button>'}
        ${['PENDIENTE', 'ACEPTADA'].includes(c.estado) && c.cliente && !fila?.idPedido
          ? `<button type="button" class="boton boton--sec" id="det-pedido">${icono('pedido', 'ico ico--sm')} Solicitar pedido</button>`
          : ''}
        ${fila?.idPedido ? '<a class="boton boton--sec" href="#/pedidos">Ver pedido</a>' : ''}
        ${
          c.estado === 'PENDIENTE'
            ? `<button type="button" class="boton boton--peligro-sec" id="det-rechazar">Rechazada</button>
               <button type="button" class="boton" id="det-aceptar">Aceptada</button>`
            : ''
        }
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
  zona.querySelector('#det-pdf').addEventListener('click', () => bajarPdf(c));
  const cambiar = async (estado) => {
    try {
      await api.patch(`/cotizaciones/${c.id}/estado`, { estado });
      notificar(`${c.nroCotizacion} marcada como ${ESTADOS[estado].toLowerCase()}`);
      cerrar();
      cargarHistorial(cuerpo, mostrar);
    } catch (e) {
      notificar(e.message, 'error', 6000);
    }
  };
  zona.querySelector('#det-aceptar')?.addEventListener('click', () => cambiar('ACEPTADA'));
  zona.querySelector('#det-rechazar')?.addEventListener('click', () => cambiar('RECHAZADA'));
  zona.querySelector('#det-pedido')?.addEventListener('click', () => {
    cerrar();
    solicitarPedido(c);
  });
  const copiar = (modificar) => {
    // Copia las medidas; los precios se toman del catálogo vigente.
    const t = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
    const bloques = (tipo) =>
      k.items
        .filter((i) => i.tipo === tipo)
        .map((i) => ({ cantidad: t(i.cantidad), alto: t(i.alto), ancho: t(i.ancho), largo: t(i.largo), complemento: i.complemento }));
    navegacion.borradorVigueta = {
      modificando: modificar ? { id: c.id, nro: c.nroCotizacion } : null,
      cliente: c.cliente,
      idEmpresaVigueta: c.idEmpresaVigueta,
      idEmpresaPlastoformo: c.idEmpresaPlastoformo,
      viguetas: k.items
        .filter((i) => i.tipo === 'VIGUETA')
        .map((i) => ({ cantidad: t(i.cantidad), medida: t(i.medida), serie: i.serie, precioMetro: '' })),
      plastoformos: bloques('PLASTOFORMO'),
      casetones: bloques('CASETON'),
      transporte: k.transporte.map((x) => ({ ...x })),
      cantidadOveroles: k.cantidadOveroles ? t(k.cantidadOveroles) : '',
      costoGrua: Number(k.costoGrua) ? t(k.costoGrua) : '',
      otrosGastos: Number(k.otrosGastos) ? t(k.otrosGastos) : '',
      observacion: c.observacion || '',
    };
    cerrar();
    window.location.hash = '#/cotizador/viguetas';
    notificar(modificar ? 'Precios actualizados al catálogo vigente' : 'Medidas copiadas con los precios vigentes', 'info');
  };
  zona.querySelector('#det-recotizar')?.addEventListener('click', () => copiar(false));
  zona.querySelector('#det-modificar')?.addEventListener('click', () => copiar(true));
}
