// Cotización de viguetas, plastoformo y casetones (formato PAGOS_VIGUETAS).
// El cálculo lo hace el servidor (/cotizaciones/viguetas/calcular) para que la
// vista previa y lo guardado coincidan exactamente.
// - Precio final = precio de lista + transporte + overoles + grúa + otros,
//   con el incremento prorrateado según la participación de cada ítem.
// - Solo el ADMINISTRADOR puede modificar precios, descuentos y costos.
import { api, descargar, sesion } from '../api/http.js';
import { selectorCliente } from '../ui/selectorCliente.js';
import { notificar } from '../ui/notificacion.js';
import { icono } from '../ui/iconos.js';
import { bs, escapar, fechaCorta } from '../ui/formato.js';
import { navegacion } from './navegacionCotizador.js';

const DIAS_VALIDEZ = 3;
const DIAS_VALIDEZ_MAX = 30;
const COSTO_OVEROL = 55;
const CLAVE_TRANSPORTE = 'triguero.transporte';
const TIPOS = { VIGUETA: 'Vigueta', PLASTOFORMO: 'Plastoformo', CASETON: 'Casetón' };

/* ---------------- utilidades ---------------- */

const num = (v) => {
  const t = String(v ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};
const r2 = (n) => Math.round(n * 100) / 100;
const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dias = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return iso(d);
};
const dec = (v, max = 2) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: max }).format(Number(v) || 0);
const pct = (v) => `${dec(Number(v) * 100, 2)} %`;
const texto = (v) => (v === null || v === undefined || Number.isNaN(v) ? '' : String(v).replace('.', ','));

/** Misma fórmula que el servidor: km × 2 × (precio ÷ rendimiento + mantenimiento). */
export function costoTransporte({ km, precioCombustible, rendimientoKmLitro, mantenimientoKm }) {
  if (!(km > 0) || !(precioCombustible > 0) || !(rendimientoKmLitro > 0)) return NaN;
  const porKm = Math.round((precioCombustible / rendimientoKmLitro) * 1e6) / 1e6 + (mantenimientoKm || 0);
  return r2(km * 2 * porKm);
}

/* ---------------- estado ---------------- */

const filaVigueta = () => ({ cantidad: '', medida: '', serie: '', precioMetro: '' });
const filaBloque = () => ({ cantidad: '', alto: '', ancho: '', largo: '' });

function estadoInicial() {
  return {
    cliente: null,
    validez: dias(DIAS_VALIDEZ),
    idEmpresaVigueta: null,
    idEmpresaPlastoformo: null,
    viguetas: [filaVigueta()],
    plastoformos: [],
    casetones: [],
    transporte: [],
    cantidadOveroles: '',
    costoGrua: '',
    otrosGastos: '',
    observacion: '',
    ajustes: { descuentoVigueta: '', descuentoPlastoformo: '', precioM3: '', costoOverol: '' },
    calculo: null,
    error: null,
    guardada: null,
  };
}

let vs = estadoInicial();
let catalogo = null;
let esAdmin = false;
let temporizador;
let consulta = 0;


const empresa = (id) => catalogo?.find((e) => e.id === Number(id));

/* ================================================================
   VISTA
   ================================================================ */

export async function vistaViguetas(area, _modulo, usuario) {
  esAdmin = usuario?.rol === 'ADMINISTRADOR';
  // Datos copiados desde el historial (recotizar).
  if (navegacion.borradorVigueta) {
    vs = { ...estadoInicial(), ...navegacion.borradorVigueta };
    navegacion.borradorVigueta = null;
  }
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <a class="volver" href="#/cotizador">${icono('flecha', 'ico ico--xs ico--izq')} Cotizador</a>
          <h1 class="modulo__titulo">Cotización de viguetas</h1>
          <p class="modulo__sub">Viguetas por metro lineal, plastoformo y casetones por m³, con transporte y gastos prorrateados.</p>
        </div>
        <div class="modulo__acciones">
          <button type="button" class="boton boton--sec" id="btn-precios">${icono('precios', 'ico ico--sm')} ${esAdmin ? 'Editar precios' : 'Ver precios'}</button>
        </div>
      </header>
      <div id="vig-cuerpo"><div class="tarjeta es-cargando"><span class="hueso"></span><span class="hueso hueso--sm"></span></div></div>
      <div id="vig-capa"></div>
    </section>`;

  area.querySelector('#btn-precios').addEventListener('click', () => abrirPrecios(area));
  try {
    catalogo = await api.get('/viguetas/catalogo');
  } catch (e) {
    area.querySelector('#vig-cuerpo').innerHTML = `<div class="tarjeta vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  if (!vs.idEmpresaVigueta) vs.idEmpresaVigueta = catalogo.find((e) => e.series.length)?.id ?? null;
  if (!vs.idEmpresaPlastoformo) vs.idEmpresaPlastoformo = catalogo.find((e) => Number(e.precioM3Plastoformo) > 0)?.id ?? null;
  pintar(area);
}

function pintar(area) {
  const cuerpo = area.querySelector('#vig-cuerpo');
  if (vs.guardada) {
    pintarGuardada(area, cuerpo);
    return;
  }
  const opcionesEmpresa = (sel, filtro) =>
    catalogo
      .filter(filtro)
      .map((e) => `<option value="${e.id}" ${Number(sel) === e.id ? 'selected' : ''}>${escapar(e.nombre)}</option>`)
      .join('');

  cuerpo.innerHTML = `
    <div class="cotizador">
      <div class="cotizador__principal">
        <section class="tarjeta aparece" style="--i:1">
          <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo"><span class="paso">1</span>Cliente</h2></div></header>
          <div id="vig-cliente"></div>
        </section>

        <section class="tarjeta aparece" style="--i:2">
          <header class="tarjeta__cab">
            <div>
              <h2 class="tarjeta__titulo"><span class="paso">2</span>Viguetas</h2>
              <p class="tarjeta__sub">Metros lineales = cantidad × medida. Precio por metro según la serie.</p>
            </div>
            <label class="campo-inline">Empresa
              <select id="emp-vig">${opcionesEmpresa(vs.idEmpresaVigueta, (e) => e.series.length)}</select>
            </label>
          </header>
          ${esAdmin ? `<div class="ajustes-admin"><label>Descuento de fábrica<span class="campo-num"><input data-ajuste="descuentoVigueta" inputmode="decimal" value="${texto(vs.ajustes.descuentoVigueta)}" placeholder="${dec(empresa(vs.idEmpresaVigueta)?.descuentoVigueta * 100)}" /><span class="campo-num__sufijo">%</span></span></label></div>` : ''}
          <div class="tabla-env tabla-env--form">
            <table class="tabla tabla--form">
              <thead><tr><th>Cantidad</th><th>Medida (m)</th><th class="num">Metros</th><th>Serie</th><th class="num">Precio / m ${esAdmin ? '' : `<span class="candado" title="Solo el administrador puede modificar precios">${icono('precios', 'ico ico--xs')}</span>`}</th><th class="num">Subtotal</th><th></th></tr></thead>
              <tbody id="filas-vig"></tbody>
            </table>
          </div>
          <button type="button" class="enlace enlace--boton" data-agregar="viguetas">${icono('mas', 'ico ico--xs')} Agregar vigueta</button>
        </section>

        <section class="tarjeta aparece" style="--i:3">
          <header class="tarjeta__cab">
            <div>
              <h2 class="tarjeta__titulo"><span class="paso">3</span>Plastoformo y casetones</h2>
              <p class="tarjeta__sub">Precio unitario = alto × ancho × largo × precio por m³.</p>
            </div>
            <label class="campo-inline">Empresa
              <select id="emp-pla">${opcionesEmpresa(vs.idEmpresaPlastoformo, (e) => Number(e.precioM3Plastoformo) > 0)}</select>
            </label>
          </header>
          <div class="ajustes-admin">
            <label>Precio por m³
              <span class="campo-num"><input data-ajuste="precioM3" inputmode="decimal" ${esAdmin ? '' : 'readonly'} value="${texto(vs.ajustes.precioM3)}" placeholder="${dec(empresa(vs.idEmpresaPlastoformo)?.precioM3Plastoformo, 4)}" /><span class="campo-num__sufijo">Bs</span></span>
            </label>
            ${esAdmin ? `<label>Descuento de fábrica<span class="campo-num"><input data-ajuste="descuentoPlastoformo" inputmode="decimal" value="${texto(vs.ajustes.descuentoPlastoformo)}" placeholder="${dec(empresa(vs.idEmpresaPlastoformo)?.descuentoPlastoformo * 100)}" /><span class="campo-num__sufijo">%</span></span></label>` : ''}
          </div>
          <h3 class="subtitulo">Plastoformo</h3>
          ${tablaBloques('plastoformos')}
          <button type="button" class="enlace enlace--boton" data-agregar="plastoformos">${icono('mas', 'ico ico--xs')} Agregar plastoformo</button>
          <h3 class="subtitulo">Casetones</h3>
          ${tablaBloques('casetones')}
          <button type="button" class="enlace enlace--boton" data-agregar="casetones">${icono('mas', 'ico ico--xs')} Agregar casetón</button>
        </section>

        <section class="tarjeta aparece" style="--i:4">
          <header class="tarjeta__cab">
            <div>
              <h2 class="tarjeta__titulo"><span class="paso">4</span>Transporte y gastos</h2>
              <p class="tarjeta__sub">Se suman al precio de lista y se prorratean entre los ítems.</p>
            </div>
            <button type="button" class="boton boton--sm" id="btn-transporte">${icono('compras', 'ico ico--sm')} Agregar a cotización transporte</button>
          </header>
          <ul class="tramos" id="tramos"></ul>
          <div class="rejilla-gastos">
            <label>Overoles (personas)<input data-gasto="cantidadOveroles" inputmode="numeric" value="${texto(vs.cantidadOveroles)}" placeholder="0" /></label>
            <label>Costo por overol
              <span class="campo-num"><input data-ajuste="costoOverol" inputmode="decimal" ${esAdmin ? '' : 'readonly'} value="${texto(vs.ajustes.costoOverol)}" placeholder="${COSTO_OVEROL}" /><span class="campo-num__sufijo">Bs</span></span>
            </label>
            <label>Grúa<span class="campo-num"><input data-gasto="costoGrua" inputmode="decimal" value="${texto(vs.costoGrua)}" placeholder="0" /><span class="campo-num__sufijo">Bs</span></span></label>
            <label>Otros gastos<span class="campo-num"><input data-gasto="otrosGastos" inputmode="decimal" value="${texto(vs.otrosGastos)}" placeholder="0" /><span class="campo-num__sufijo">Bs</span></span></label>
          </div>
          <label class="obs">Observaciones<textarea id="obs" maxlength="300" rows="2">${escapar(vs.observacion)}</textarea></label>
        </section>

        <section class="tarjeta aparece" style="--i:5">
          <header class="tarjeta__cab">
            <div>
              <h2 class="tarjeta__titulo">Distribución del precio final</h2>
              <p class="tarjeta__sub">Cada ítem recibe una parte de los gastos proporcional a su peso en el precio de lista.</p>
            </div>
          </header>
          <div id="prorrateo"></div>
        </section>
      </div>

      <aside class="cotizador__resumen">
        <section class="tarjeta resumen aparece" style="--i:2" aria-labelledby="vig-res-titulo">
          <h2 class="tarjeta__titulo" id="vig-res-titulo">Resumen</h2>
          <dl class="resumen__datos" id="vig-res"></dl>
          <label class="resumen__validez">Válida hasta
            <input type="date" id="vig-validez" value="${vs.validez}" min="${dias(0)}" max="${dias(DIAS_VALIDEZ_MAX)}" />
          </label>
          <div class="resumen__total">
            <span>Precio final</span>
            <strong id="vig-total">${bs(0)}</strong>
          </div>
          <div id="vig-interno"></div>
          <button type="button" class="boton boton--bloque" id="vig-guardar" disabled>Guardar cotización</button>
          <p class="resumen__nota" id="vig-nota">Agregue al menos un ítem.</p>
        </section>
      </aside>
    </div>`;

  selectorCliente(cuerpo.querySelector('#vig-cliente'), {
    actual: vs.cliente,
    alCambiar: (c) => {
      vs.cliente = c;
      actualizarResumen(cuerpo);
    },
  });

  pintarFilas(cuerpo);
  pintarTramos(area, cuerpo);

  cuerpo.querySelector('#emp-vig').addEventListener('change', (e) => {
    vs.idEmpresaVigueta = Number(e.target.value);
    const series = empresa(vs.idEmpresaVigueta)?.series.map((s) => s.serie) || [];
    vs.viguetas.forEach((f) => {
      if (!series.includes(f.serie)) f.serie = '';
    });
    vs.ajustes.descuentoVigueta = '';
    pintar(area);
  });
  cuerpo.querySelector('#emp-pla').addEventListener('change', (e) => {
    vs.idEmpresaPlastoformo = Number(e.target.value);
    vs.ajustes.precioM3 = '';
    vs.ajustes.descuentoPlastoformo = '';
    pintar(area);
  });
  cuerpo.querySelectorAll('[data-agregar]').forEach((b) =>
    b.addEventListener('click', () => {
      const lista = b.dataset.agregar;
      vs[lista].push(lista === 'viguetas' ? filaVigueta() : filaBloque());
      pintarFilas(cuerpo);
      const filas = cuerpo.querySelectorAll(`[data-lista="${lista}"]`);
      filas[filas.length - 1]?.querySelector('input')?.focus();
    }),
  );
  cuerpo.querySelectorAll('[data-ajuste]').forEach((inp) =>
    inp.addEventListener('input', () => {
      if (!esAdmin) return;
      vs.ajustes[inp.dataset.ajuste] = inp.value;
      programarCalculo(cuerpo);
    }),
  );
  cuerpo.querySelectorAll('[data-gasto]').forEach((inp) =>
    inp.addEventListener('input', () => {
      vs[inp.dataset.gasto] = inp.value;
      programarCalculo(cuerpo);
    }),
  );
  cuerpo.querySelector('#obs').addEventListener('input', (e) => {
    vs.observacion = e.target.value;
  });
  cuerpo.querySelector('#vig-validez').addEventListener('change', (e) => {
    vs.validez = e.target.value;
    actualizarResumen(cuerpo);
  });
  cuerpo.querySelector('#btn-transporte').addEventListener('click', () => abrirTransporte(area, cuerpo));
  cuerpo.querySelector('#vig-guardar').addEventListener('click', () => guardar(area, cuerpo));

  if (vs.calculo) mostrarCalculo(cuerpo);
  programarCalculo(cuerpo, 0);
}

function tablaBloques(lista) {
  return `
    <div class="tabla-env tabla-env--form">
      <table class="tabla tabla--form">
        <thead><tr><th>Cantidad</th><th>Alto (m)</th><th>Ancho (m)</th><th>Largo (m)</th><th class="num">Precio unit.</th><th class="num">Subtotal</th><th></th></tr></thead>
        <tbody id="filas-${lista}"></tbody>
      </table>
    </div>`;
}

/* ---------------- filas ---------------- */

function pintarFilas(cuerpo) {
  const emp = empresa(vs.idEmpresaVigueta);
  const series = emp?.series || [];
  cuerpo.querySelector('#filas-vig').innerHTML = vs.viguetas.length
    ? vs.viguetas
        .map(
          (f, i) => `
      <tr data-lista="viguetas" data-i="${i}">
        <td><input class="in-num" data-campo="cantidad" inputmode="decimal" value="${texto(f.cantidad)}" aria-label="Cantidad de viguetas" /></td>
        <td><input class="in-num" data-campo="medida" inputmode="decimal" value="${texto(f.medida)}" aria-label="Medida en metros" /></td>
        <td class="num" data-out="metros">—</td>
        <td>
          <select data-campo="serie" aria-label="Serie">
            <option value="">Serie…</option>
            ${series.map((s) => `<option value="${escapar(s.serie)}" ${s.serie === f.serie ? 'selected' : ''}>${escapar(s.serie)}</option>`).join('')}
          </select>
        </td>
        <td class="num">
          <input class="in-num in-precio" data-campo="precioMetro" inputmode="decimal" ${esAdmin ? '' : 'readonly tabindex="-1"'}
                 value="${texto(f.precioMetro)}" placeholder="${f.serie ? dec(series.find((s) => s.serie === f.serie)?.precioMetro) : '—'}"
                 aria-label="Precio por metro" title="${esAdmin ? 'Vacío = precio de lista' : 'Solo el administrador puede modificar precios'}" />
        </td>
        <td class="num" data-out="subtotal">—</td>
        <td><button type="button" class="icono-boton" data-quitar aria-label="Quitar fila">×</button></td>
      </tr>`,
        )
        .join('')
    : '<tr><td colspan="7" class="suave celda-vacia">Sin viguetas.</td></tr>';

  for (const lista of ['plastoformos', 'casetones']) {
    cuerpo.querySelector(`#filas-${lista}`).innerHTML = vs[lista].length
      ? vs[lista]
          .map(
            (f, i) => `
        <tr data-lista="${lista}" data-i="${i}">
          <td><input class="in-num" data-campo="cantidad" inputmode="decimal" value="${texto(f.cantidad)}" aria-label="Cantidad" /></td>
          <td><input class="in-num" data-campo="alto" inputmode="decimal" value="${texto(f.alto)}" aria-label="Alto en metros" /></td>
          <td><input class="in-num" data-campo="ancho" inputmode="decimal" value="${texto(f.ancho)}" aria-label="Ancho en metros" /></td>
          <td><input class="in-num" data-campo="largo" inputmode="decimal" value="${texto(f.largo)}" aria-label="Largo en metros" /></td>
          <td class="num" data-out="precio">—</td>
          <td class="num" data-out="subtotal">—</td>
          <td><button type="button" class="icono-boton" data-quitar aria-label="Quitar fila">×</button></td>
        </tr>`,
          )
          .join('')
      : `<tr><td colspan="7" class="suave celda-vacia">Sin ${lista === 'plastoformos' ? 'plastoformo' : 'casetones'}.</td></tr>`;
  }

  cuerpo.querySelectorAll('tr[data-lista]').forEach((tr) => {
    const fila = vs[tr.dataset.lista][Number(tr.dataset.i)];
    tr.querySelectorAll('[data-campo]').forEach((inp) => {
      const ev = inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(ev, () => {
        if (inp.dataset.campo === 'precioMetro' && !esAdmin) return;
        fila[inp.dataset.campo] = inp.value;
        if (inp.dataset.campo === 'serie') {
          fila.precioMetro = '';
          const p = tr.querySelector('[data-campo="precioMetro"]');
          p.value = '';
          p.placeholder = dec(empresa(vs.idEmpresaVigueta)?.series.find((s) => s.serie === inp.value)?.precioMetro) || '—';
        }
        programarCalculo(cuerpo);
      });
    });
    tr.querySelector('[data-quitar]').addEventListener('click', () => {
      vs[tr.dataset.lista].splice(Number(tr.dataset.i), 1);
      pintarFilas(cuerpo);
      programarCalculo(cuerpo, 0);
    });
  });
}

/* ---------------- solicitud y cálculo ---------------- */

const opcional = (v) => {
  const n = num(v);
  return Number.isNaN(n) ? null : n;
};

/** Arma la solicitud con las filas completas y recuerda a qué fila corresponde cada ítem. */
function solicitud() {
  const mapa = [];
  const viguetas = [];
  vs.viguetas.forEach((f, i) => {
    const c = num(f.cantidad);
    const m = num(f.medida);
    if (c > 0 && m > 0 && f.serie) {
      const item = { cantidad: c, medida: m, serie: f.serie };
      if (esAdmin && opcional(f.precioMetro) !== null) item.precioMetro = opcional(f.precioMetro);
      viguetas.push(item);
      mapa.push(['viguetas', i]);
    }
  });
  const bloques = (lista) =>
    vs[lista].flatMap((f, i) => {
      const v = { cantidad: num(f.cantidad), alto: num(f.alto), ancho: num(f.ancho), largo: num(f.largo) };
      if (Object.values(v).every((x) => x > 0)) {
        mapa.push([lista, i]);
        return [v];
      }
      return [];
    });
  const plastoformos = bloques('plastoformos');
  const casetones = bloques('casetones');

  const s = {
    idCliente: vs.cliente?.id ?? null,
    fechaValidez: vs.validez,
    idEmpresaVigueta: viguetas.length ? vs.idEmpresaVigueta : null,
    idEmpresaPlastoformo: plastoformos.length || casetones.length ? vs.idEmpresaPlastoformo : null,
    viguetas,
    plastoformos,
    casetones,
    transporte: vs.transporte,
    cantidadOveroles: Math.max(0, Math.trunc(opcional(vs.cantidadOveroles) ?? 0)),
    costoGrua: Math.max(0, opcional(vs.costoGrua) ?? 0),
    otrosGastos: Math.max(0, opcional(vs.otrosGastos) ?? 0),
    observacion: vs.observacion || null,
  };
  if (esAdmin) {
    const a = vs.ajustes;
    if (opcional(a.descuentoVigueta) !== null) s.descuentoVigueta = opcional(a.descuentoVigueta) / 100;
    if (opcional(a.descuentoPlastoformo) !== null) s.descuentoPlastoformo = opcional(a.descuentoPlastoformo) / 100;
    if (opcional(a.precioM3) !== null) s.precioM3 = opcional(a.precioM3);
    if (opcional(a.costoOverol) !== null) s.costoOverol = opcional(a.costoOverol);
  }
  return { s, mapa, items: viguetas.length + plastoformos.length + casetones.length };
}

function programarCalculo(cuerpo, ms = 250) {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => calcular(cuerpo), ms);
}

async function calcular(cuerpo) {
  const { s, mapa, items } = solicitud();
  const mia = ++consulta;
  if (!items) {
    vs.calculo = null;
    vs.error = null;
    vs.mapa = [];
    mostrarCalculo(cuerpo);
    return;
  }
  try {
    const r = await api.post('/cotizaciones/viguetas/calcular', s);
    if (mia !== consulta) return;
    vs.calculo = r;
    vs.mapa = mapa;
    vs.error = null;
  } catch (e) {
    if (mia !== consulta) return;
    vs.error = e.message;
  }
  mostrarCalculo(cuerpo);
}

/* ---------------- resultados ---------------- */

function mostrarCalculo(cuerpo) {
  if (!cuerpo.querySelector('#vig-total')) return;
  const c = vs.calculo;

  // Celdas calculadas de cada fila.
  cuerpo.querySelectorAll('tr[data-lista] [data-out]').forEach((td) => (td.textContent = '—'));
  if (c) {
    c.items.forEach((it, k) => {
      const [lista, i] = vs.mapa[k] || [];
      const tr = cuerpo.querySelector(`tr[data-lista="${lista}"][data-i="${i}"]`);
      if (!tr) return;
      const set = (n, v) => {
        const td = tr.querySelector(`[data-out="${n}"]`);
        if (td) td.textContent = v;
      };
      set('metros', `${dec(it.metrosLineales)} ml`);
      set('precio', bs(it.precioUnitario));
      set('subtotal', bs(it.subtotalLista));
    });
  }

  // Prorrateo.
  const pr = cuerpo.querySelector('#prorrateo');
  if (!c) {
    pr.innerHTML = '<div class="vacio"><p>Complete al menos una fila para ver la distribución.</p></div>';
  } else {
    const desc = (it) =>
      it.tipo === 'VIGUETA'
        ? `${dec(it.cantidad)} × ${dec(it.medida)} m · ${escapar(it.serie)}`
        : `${dec(it.cantidad)} u · ${dec(it.alto, 3)} × ${dec(it.ancho, 3)} × ${dec(it.largo, 3)} m`;
    pr.innerHTML = `
      <div class="tabla-env">
        <table class="tabla tabla--prorrateo">
          <thead><tr><th>Ítem</th><th class="num">Precio de lista</th><th class="num">Participación</th><th class="num">+ Gastos</th><th class="num">Precio final</th><th class="num">Unitario final</th></tr></thead>
          <tbody>
            ${c.items
              .map(
                (it) => `
              <tr>
                <th scope="row"><span class="etiqueta">${TIPOS[it.tipo]}</span> <small class="suave">${desc(it)}</small></th>
                <td class="num">${bs(it.subtotalLista)}</td>
                <td class="num">${dec(it.participacion)} %</td>
                <td class="num suave">${bs(it.incremento)}</td>
                <td class="num"><strong>${bs(it.subtotalFinal)}</strong></td>
                <td class="num">${bs(it.precioUnitarioFinal)}<small class="suave">${it.tipo === 'VIGUETA' ? ' /m' : ' /u'}</small></td>
              </tr>`,
              )
              .join('')}
          </tbody>
          <tfoot>
            <tr><th>Total</th><td class="num">${bs(c.precioLista)}</td><td class="num">100 %</td><td class="num">${bs(c.totalGastos)}</td><td class="num"><strong>${bs(c.precioFinal)}</strong></td><td></td></tr>
          </tfoot>
        </table>
      </div>`;
  }
  actualizarResumen(cuerpo);
}

function actualizarResumen(cuerpo) {
  const c = vs.calculo;
  const dl = cuerpo.querySelector('#vig-res');
  if (!dl) return;
  const fila = (t, v, clase = '') => `<div class="${clase}"><dt>${t}</dt><dd>${v}</dd></div>`;
  dl.innerHTML = [
    fila('Cliente', vs.cliente ? escapar(vs.cliente.nombre) : '—'),
    fila('Precio de lista', bs(c?.precioLista ?? 0)),
    fila('Transporte', bs(c?.costoTransporte ?? 0), 'es-gasto'),
    fila(`Overoles${c?.cantidadOveroles ? ` (${c.cantidadOveroles} × ${dec(c.costoOverol)})` : ''}`, bs(c?.costoOveroles ?? 0), 'es-gasto'),
    fila('Grúa', bs(c?.costoGrua ?? 0), 'es-gasto'),
    fila('Otros', bs(c?.otrosGastos ?? 0), 'es-gasto'),
  ].join('');
  cuerpo.querySelector('#vig-total').textContent = bs(c?.precioFinal ?? 0);

  const interno = cuerpo.querySelector('#vig-interno');
  interno.innerHTML =
    esAdmin && c
      ? `<dl class="resumen__datos resumen__interno">
          <div><dt>A cancelar a fábrica</dt><dd>${bs(c.precioFabrica)}</dd></div>
          <div><dt>Adelanto sugerido (20 %)</dt><dd>${bs(c.adelantoFabrica)}</dd></div>
          <div class="es-ganancia"><dt>Ganancia estimada</dt><dd>${bs(c.ganancia)}</dd></div>
        </dl>`
      : '';

  const error =
    vs.error ||
    (!c ? 'Agregue al menos un ítem completo.' : null) ||
    (!vs.validez || vs.validez < dias(0) || vs.validez > dias(DIAS_VALIDEZ_MAX) ? `La validez debe estar entre hoy y ${DIAS_VALIDEZ_MAX} días.` : null);
  cuerpo.querySelector('#vig-guardar').disabled = !!error;
  const nota = cuerpo.querySelector('#vig-nota');
  nota.textContent = error || 'Listo para guardar.';
  nota.classList.toggle('es-listo', !error);
  nota.classList.toggle('texto-error', !!vs.error);
}

/* ---------------- transporte ---------------- */

function pintarTramos(area, cuerpo) {
  const ul = cuerpo.querySelector('#tramos');
  if (!vs.transporte.length) {
    ul.innerHTML = '<li class="tramos__vacio">Sin transporte. Use el botón para calcularlo o ingresarlo.</li>';
    return;
  }
  ul.innerHTML = vs.transporte
    .map((t, i) => {
      const detalle =
        t.modo === 'CALCULADO'
          ? `${dec(t.km)} km × 2 × (Bs ${dec(t.precioCombustible)} ÷ ${dec(t.rendimientoKmLitro)} km/l + Bs ${dec(t.mantenimientoKm || 0)}/km)`
          : 'Monto manual';
      return `
      <li class="tramo">
        <div class="tramo__texto">
          <strong>${escapar(t.descripcion || 'Transporte')}</strong>
          <small>${detalle}</small>
        </div>
        <span class="tramo__monto">${bs(t.modo === 'CALCULADO' ? costoTransporte(t) : t.monto)}</span>
        <button type="button" class="icono-boton" data-quitar-tramo="${i}" aria-label="Quitar transporte">×</button>
      </li>`;
    })
    .join('');
  ul.querySelectorAll('[data-quitar-tramo]').forEach((b) =>
    b.addEventListener('click', () => {
      vs.transporte.splice(Number(b.dataset.quitarTramo), 1);
      pintarTramos(area, cuerpo);
      programarCalculo(cuerpo, 0);
    }),
  );
}

function abrirTransporte(area, cuerpo) {
  const previo = JSON.parse(localStorage.getItem(CLAVE_TRANSPORTE) || '{}');
  const capa = area.querySelector('#vig-capa');
  capa.innerHTML = `
    <div class="cortina" data-cerrar></div>
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="tr-titulo">
      <header class="modal__cab">
        <h2 id="tr-titulo">Agregar transporte</h2>
        <button type="button" class="icono-boton" data-cerrar aria-label="Cerrar">×</button>
      </header>
      <div class="segmentado segmentado--bloque" role="tablist">
        <button type="button" role="tab" data-modo="CALCULADO" class="es-activo" aria-selected="true">Calcular por km</button>
        <button type="button" role="tab" data-modo="MANUAL" aria-selected="false">Monto manual</button>
      </div>
      <form class="modal__cuerpo" id="form-tr" novalidate>
        <label>Destino o descripción<input name="descripcion" maxlength="80" placeholder="Ej. Coroico" value="${escapar(previo.descripcion || '')}" /></label>
        <div data-panel="CALCULADO" class="rejilla-transporte">
          <label>Distancia (solo ida)<span class="campo-num"><input name="km" inputmode="decimal" value="${texto(previo.km)}" /><span class="campo-num__sufijo">km</span></span></label>
          <label>Precio del combustible<span class="campo-num"><input name="precioCombustible" inputmode="decimal" value="${texto(previo.precioCombustible)}" /><span class="campo-num__sufijo">Bs/l</span></span></label>
          <label>Rendimiento del camión<span class="campo-num"><input name="rendimientoKmLitro" inputmode="decimal" value="${texto(previo.rendimientoKmLitro)}" /><span class="campo-num__sufijo">km/l</span></span></label>
          <label>Mantenimiento<span class="campo-num"><input name="mantenimientoKm" inputmode="decimal" value="${texto(previo.mantenimientoKm)}" /><span class="campo-num__sufijo">Bs/km</span></span></label>
        </div>
        <div data-panel="MANUAL" hidden>
          <label>Monto del transporte<span class="campo-num"><input name="monto" inputmode="decimal" /><span class="campo-num__sufijo">Bs</span></span></label>
        </div>
        <div class="formula-caja" id="tr-formula" aria-live="polite"></div>
        <p class="error" id="tr-error" role="alert" hidden></p>
        <footer class="modal__pie">
          <button type="button" class="boton boton--sec" data-cerrar>Cancelar</button>
          <button type="submit" class="boton">Agregar a la cotización</button>
        </footer>
      </form>
    </div>`;

  let modo = 'CALCULADO';
  const form = capa.querySelector('#form-tr');
  const formula = capa.querySelector('#tr-formula');
  const err = capa.querySelector('#tr-error');
  const leer = () => {
    const d = Object.fromEntries(new FormData(form));
    return {
      descripcion: d.descripcion.trim(),
      km: num(d.km),
      precioCombustible: num(d.precioCombustible),
      rendimientoKmLitro: num(d.rendimientoKmLitro),
      mantenimientoKm: Number.isNaN(num(d.mantenimientoKm)) ? 0 : num(d.mantenimientoKm),
      monto: num(d.monto),
    };
  };
  const vista = () => {
    const d = leer();
    if (modo === 'MANUAL') {
      formula.innerHTML = d.monto >= 0 ? `<span>Transporte</span><strong>${bs(d.monto)}</strong>` : '<span class="suave">Ingrese el monto.</span>';
      return;
    }
    const v = costoTransporte(d);
    formula.innerHTML = Number.isNaN(v)
      ? '<span class="suave">Complete distancia, precio del combustible y rendimiento.</span>'
      : `<span class="mono">${dec(d.km)} km × 2 × (${dec(d.precioCombustible)} ÷ ${dec(d.rendimientoKmLitro)} + ${dec(d.mantenimientoKm)})</span><strong>${bs(v)}</strong>`;
  };
  capa.querySelectorAll('[data-modo]').forEach((b) =>
    b.addEventListener('click', () => {
      modo = b.dataset.modo;
      capa.querySelectorAll('[data-modo]').forEach((x) => {
        x.classList.toggle('es-activo', x === b);
        x.setAttribute('aria-selected', String(x === b));
      });
      capa.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== modo));
      vista();
      form.querySelector(modo === 'MANUAL' ? '[name="monto"]' : '[name="km"]').focus();
    }),
  );
  form.addEventListener('input', vista);
  const cerrar = () => {
    capa.innerHTML = '';
    document.removeEventListener('keydown', esc);
    cuerpo.querySelector('#btn-transporte')?.focus();
  };
  const esc = (e) => {
    if (e.key === 'Escape') cerrar();
  };
  document.addEventListener('keydown', esc);
  capa.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrar));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = leer();
    let tramo;
    if (modo === 'MANUAL') {
      if (!(d.monto >= 0)) {
        err.textContent = 'Ingrese un monto válido.';
        err.hidden = false;
        return;
      }
      tramo = { modo, descripcion: d.descripcion || null, monto: r2(d.monto) };
    } else {
      if (Number.isNaN(costoTransporte(d))) {
        err.textContent = 'Complete distancia, precio del combustible y rendimiento (mayores que cero).';
        err.hidden = false;
        return;
      }
      tramo = {
        modo,
        descripcion: d.descripcion || null,
        km: d.km,
        precioCombustible: d.precioCombustible,
        rendimientoKmLitro: d.rendimientoKmLitro,
        mantenimientoKm: d.mantenimientoKm,
      };
      localStorage.setItem(
        CLAVE_TRANSPORTE,
        JSON.stringify({ precioCombustible: d.precioCombustible, rendimientoKmLitro: d.rendimientoKmLitro, mantenimientoKm: d.mantenimientoKm }),
      );
    }
    vs.transporte.push(tramo);
    cerrar();
    pintarTramos(area, cuerpo);
    programarCalculo(cuerpo, 0);
    notificar('Transporte agregado; precios recalculados');
  });
  vista();
  form.querySelector('[name="descripcion"]').focus();
}

/* ---------------- guardar ---------------- */

async function guardar(area, cuerpo) {
  const { s } = solicitud();
  const btn = cuerpo.querySelector('#vig-guardar');
  btn.disabled = true;
  btn.textContent = 'Guardando…';
  try {
    vs.guardada = await api.post('/cotizaciones/viguetas', s);
    notificar(`Cotización ${vs.guardada.nroCotizacion} guardada`);
    pintar(area);
  } catch (e) {
    notificar(e.message, 'error', 6000);
    btn.textContent = 'Guardar cotización';
    btn.disabled = false;
  }
}

function pintarGuardada(area, cuerpo) {
  const c = vs.guardada;
  cuerpo.innerHTML = `
    <section class="tarjeta exito aparece">
      <div class="exito__icono" aria-hidden="true">✓</div>
      <h2 class="exito__titulo">Cotización ${escapar(c.nroCotizacion)} guardada</h2>
      <p class="exito__sub">${c.cliente ? escapar(c.cliente.nombre) : 'Sin cliente'} · ${c.calculo.items.length} ítems · válida hasta el ${fechaCorta(c.fechaValidez)}</p>
      <p class="exito__total">${bs(c.calculo.precioFinal)}</p>
      ${esAdmin ? `<p class="exito__sub">Ganancia estimada <strong>${bs(c.calculo.ganancia)}</strong> · Adelanto a fábrica ${bs(c.calculo.adelantoFabrica)}</p>` : ''}
      <div class="exito__acciones">
        <button type="button" class="boton" id="g-pdf">${icono('reportes', 'ico ico--sm')} Descargar PDF</button>
        <button type="button" class="boton boton--sec" id="g-otra">${icono('mas', 'ico ico--sm')} Nueva cotización de viguetas</button>
        <a class="boton boton--sec" href="#/cotizador" id="g-hist">Ver historial</a>
      </div>
    </section>`;
  cuerpo.querySelector('#g-pdf').addEventListener('click', async () => {
    try {
      await descargar(`/cotizaciones/${c.id}/pdf`, `${c.nroCotizacion}.pdf`);
    } catch (e) {
      notificar(e.message, 'error');
    }
  });
  cuerpo.querySelector('#g-otra').addEventListener('click', () => {
    vs = estadoInicial();
    vistaViguetas(area, null, sesion.usuario);
  });
  cuerpo.querySelector('#g-hist').addEventListener('click', () => {
    navegacion.vista = 'historial';
    vs = estadoInicial();
  });
}

/* ---------------- editor de precios ---------------- */

function abrirPrecios(area) {
  const capa = area.querySelector('#vig-capa');
  if (!catalogo) return;
  const ro = esAdmin ? '' : 'readonly';
  capa.innerHTML = `
    <div class="cortina" data-cerrar></div>
    <aside class="cajon cajon--ancho" role="dialog" aria-modal="true" aria-labelledby="pr-titulo">
      <header class="cajon__cab">
        <div>
          <h2 id="pr-titulo">Precios de prefabricados</h2>
          <p class="suave">${esAdmin ? 'Los cambios se aplican a las nuevas cotizaciones y quedan en la bitácora.' : 'Solo el administrador puede modificar los precios.'}</p>
        </div>
        <button type="button" class="icono-boton" data-cerrar aria-label="Cerrar">×</button>
      </header>
      <div class="cajon__cuerpo">
        ${catalogo
          .map(
            (e) => `
          <section class="precios-emp" data-emp="${e.id}">
            <h3>${escapar(e.nombre)}</h3>
            <div class="precios-emp__param">
              <label>Desc. viguetas<span class="campo-num"><input data-p="descuentoVigueta" inputmode="decimal" ${ro} value="${texto(r2(e.descuentoVigueta * 100))}" /><span class="campo-num__sufijo">%</span></span></label>
              <label>Precio m³ plastoformo<span class="campo-num"><input data-p="precioM3Plastoformo" inputmode="decimal" ${ro} value="${texto(e.precioM3Plastoformo)}" /><span class="campo-num__sufijo">Bs</span></span></label>
              <label>Desc. plastoformo<span class="campo-num"><input data-p="descuentoPlastoformo" inputmode="decimal" ${ro} value="${texto(r2(e.descuentoPlastoformo * 100))}" /><span class="campo-num__sufijo">%</span></span></label>
              ${esAdmin ? '<button type="button" class="boton boton--sm" data-guardar-emp>Guardar</button>' : ''}
            </div>
            ${
              e.series.length
                ? `<table class="tabla tabla--compacta">
                    <thead><tr><th>Serie</th><th>Aceros</th><th class="num">Precio / m</th>${esAdmin ? '<th></th>' : ''}</tr></thead>
                    <tbody>
                      ${e.series
                        .map(
                          (s) => `
                        <tr data-serie="${s.id}">
                          <th scope="row">${escapar(s.serie)}</th>
                          <td class="suave">${s.aceros ?? '—'}</td>
                          <td class="num"><input class="in-num" data-s="precioMetro" inputmode="decimal" ${ro} value="${texto(s.precioMetro)}" aria-label="Precio por metro ${escapar(s.serie)}" /></td>
                          ${esAdmin ? '<td><button type="button" class="boton boton--sec boton--sm" data-guardar-serie>Guardar</button></td>' : ''}
                        </tr>`,
                        )
                        .join('')}
                    </tbody>
                  </table>`
                : '<p class="suave">Sin series de viguetas registradas.</p>'
            }
          </section>`,
          )
          .join('')}
      </div>
    </aside>`;

  const cerrar = () => {
    capa.innerHTML = '';
    document.removeEventListener('keydown', esc);
  };
  const esc = (e) => {
    if (e.key === 'Escape') cerrar();
  };
  document.addEventListener('keydown', esc);
  capa.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrar));
  if (!esAdmin) return;

  capa.querySelectorAll('[data-guardar-emp]').forEach((b) =>
    b.addEventListener('click', async () => {
      const sec = b.closest('[data-emp]');
      const v = (k) => num(sec.querySelector(`[data-p="${k}"]`).value);
      const datos = {
        descuentoVigueta: v('descuentoVigueta') / 100,
        precioM3Plastoformo: v('precioM3Plastoformo'),
        descuentoPlastoformo: v('descuentoPlastoformo') / 100,
      };
      if (Object.values(datos).some((x) => Number.isNaN(x) || x < 0) || datos.descuentoVigueta > 1 || datos.descuentoPlastoformo > 1) {
        notificar('Revise los valores: descuentos entre 0 y 100 % y precio mayor o igual a cero', 'error');
        return;
      }
      try {
        await api.put(`/viguetas/empresas/${sec.dataset.emp}`, datos);
        catalogo = await api.get('/viguetas/catalogo');
        notificar('Precios de la empresa actualizados');
        pintar(area);
      } catch (e) {
        notificar(e.message, 'error');
      }
    }),
  );
  capa.querySelectorAll('[data-guardar-serie]').forEach((b) =>
    b.addEventListener('click', async () => {
      const tr = b.closest('[data-serie]');
      const precio = num(tr.querySelector('[data-s="precioMetro"]').value);
      if (!(precio > 0)) {
        notificar('El precio por metro debe ser mayor que cero', 'error');
        return;
      }
      try {
        await api.put(`/viguetas/series/${tr.dataset.serie}`, { precioMetro: precio });
        catalogo = await api.get('/viguetas/catalogo');
        notificar(`Precio de ${tr.querySelector('th').textContent} actualizado`);
        pintar(area);
      } catch (e) {
        notificar(e.message, 'error');
      }
    }),
  );
}
