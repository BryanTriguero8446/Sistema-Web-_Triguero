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
import { abrirTransporte, pintarTramos } from '../ui/transporte.js';

const DIAS_VALIDEZ = 3;
const DIAS_VALIDEZ_MAX = 30;
const COSTO_OVEROL = 55;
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
const fechaHoraCorta = (iso) =>
  new Intl.DateTimeFormat('es-BO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    .format(new Date(iso))
    .replace('.', '');
const texto = (v) => (v === null || v === undefined || Number.isNaN(v) ? '' : String(v).replace('.', ','));

/* ---------------- estado ---------------- */

const filaVigueta = () => ({ cantidad: '', medida: '', serie: '', precioMetro: '' });
const filaBloque = () => ({ cantidad: '', alto: '', ancho: '', largo: '', idComplemento: complementoPorDefecto() });

/** Tipo de complemento por defecto: el de menor precio por m³ de la empresa (el catálogo viene ordenado). */
const complementoPorDefecto = () => String(empresa(vs.idEmpresaPlastoformo)?.complementos?.[0]?.id ?? '');

/** Texto del rango de largo de una serie, o '' si no tiene. */
const metros2 = (v) => new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(v));
const textoRango = (s) => (s && s.rangoMin != null && s.rangoMax != null ? `${metros2(s.rangoMin)} – ${metros2(s.rangoMax)} m` : '');

/** true si la medida está fuera del rango recomendado de la serie. */
const fueraDeRango = (s, medida) =>
  !!s && medida > 0 && ((s.rangoMin != null && medida < Number(s.rangoMin)) || (s.rangoMax != null && medida > Number(s.rangoMax)));

function estadoInicial() {
  return {
    cliente: null,
    validez: dias(DIAS_VALIDEZ),
    /** { id, nro } cuando se modifica una cotización existente. */
    modificando: null,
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
  // Cotización copiada: el tipo de complemento llega por nombre.
  const tiposPla = empresa(vs.idEmpresaPlastoformo)?.complementos || [];
  [...vs.plastoformos, ...vs.casetones].forEach((f) => {
    if (f.idComplemento === undefined) f.idComplemento = String(tiposPla.find((t) => t.nombre === f.complemento)?.id ?? '');
  });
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

  const recargo = Number(empresa(vs.idEmpresaVigueta)?.recargo || 0);
  cuerpo.innerHTML = `
    ${
      vs.modificando
        ? `<div class="aviso aviso--modificar aparece" role="status">
            <span>${icono('editar', 'ico ico--sm')} Modificando <strong>${escapar(vs.modificando.nro)}</strong> con los precios actuales del catálogo. Se emitirá de nuevo por 24 horas.</span>
            <button type="button" class="boton boton--sec boton--sm" id="vig-cancelar-mod">Cancelar</button>
          </div>`
        : ''
    }
    <div class="cotizador">
      <div class="cotizador__principal">
        <section class="tarjeta aparece" style="--i:1">
          <header class="tarjeta__cab"><div><h2 class="tarjeta__titulo"><span class="paso">1</span>Cliente</h2></div></header>
          <div id="vig-cliente"></div>
        </section>

        <section class="tarjeta aparece" style="--i:2">
          <header class="tarjeta__cab">
            <div>
              <h2 class="tarjeta__titulo"><span class="paso">2</span>Viguetas ${recargo > 0 ? `<span class="etiqueta etiqueta--fijo" title="Los vendedores operan con ${dec(recargo * 100)} % sobre el precio regular">Precio vendedor +${dec(recargo * 100)} %</span>` : ''}</h2>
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
            <label>${empresa(vs.idEmpresaPlastoformo)?.complementos?.length ? 'Precio general por m³' : 'Precio por m³'}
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
          <p class="resumen__vigencia">${icono('alerta', 'ico ico--xs')} Vigencia de 24 horas desde que se guarda.</p>
          <div class="resumen__total">
            <span>Precio final</span>
            <strong id="vig-total">${bs(0)}</strong>
          </div>
          <div id="vig-interno"></div>
          <button type="button" class="boton boton--bloque" id="vig-guardar" disabled>${vs.modificando ? 'Guardar cambios' : 'Guardar cotización'}</button>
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
  pintarTramosVig(area, cuerpo);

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
    const tipos = (empresa(vs.idEmpresaPlastoformo)?.complementos || []).map((t) => String(t.id));
    [...vs.plastoformos, ...vs.casetones].forEach((f) => {
      if (f.idComplemento && !tipos.includes(f.idComplemento)) f.idComplemento = complementoPorDefecto();
      else if (!f.idComplemento && tipos.length) f.idComplemento = complementoPorDefecto();
    });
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
  cuerpo.querySelector('#vig-cancelar-mod')?.addEventListener('click', () => {
    vs = estadoInicial();
    navegacion.vista = 'historial';
    window.location.hash = '#/cotizador';
  });
  cuerpo.querySelector('#vig-validez')?.addEventListener('change', (e) => {
    vs.validez = e.target.value;
    actualizarResumen(cuerpo);
  });
  cuerpo.querySelector('#btn-transporte').addEventListener('click', () => abrirTransporteVig(area, cuerpo));
  cuerpo.querySelector('#vig-guardar').addEventListener('click', () => guardar(area, cuerpo));

  if (vs.calculo) mostrarCalculo(cuerpo);
  programarCalculo(cuerpo, 0);
}

function tablaBloques(lista) {
  const conTipo = !!empresa(vs.idEmpresaPlastoformo)?.complementos?.length;
  return `
    <div class="tabla-env tabla-env--form">
      <table class="tabla tabla--form">
        <thead><tr><th>Cantidad</th>${conTipo ? '<th>Tipo</th>' : ''}<th>Alto (m)</th><th>Ancho (m)</th><th>Largo (m)</th><th class="num">Precio unit.</th><th class="num">Subtotal</th><th></th></tr></thead>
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
        <td>
          <input class="in-num" data-campo="medida" inputmode="decimal" value="${texto(f.medida)}" aria-label="Medida en metros" />
          <small class="aviso-rango" data-rango hidden></small>
        </td>
        <td class="num" data-out="metros">—</td>
        <td>
          <select data-campo="serie" aria-label="Serie">
            <option value="">Serie…</option>
            ${series.map((s) => `<option value="${escapar(s.serie)}" ${s.serie === f.serie ? 'selected' : ''}>${escapar(s.serie)}${textoRango(s) ? ` · ${textoRango(s)}` : ''}</option>`).join('')}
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

  const tipos = empresa(vs.idEmpresaPlastoformo)?.complementos || [];
  const empPla = empresa(vs.idEmpresaPlastoformo);
  for (const lista of ['plastoformos', 'casetones']) {
    cuerpo.querySelector(`#filas-${lista}`).innerHTML = vs[lista].length
      ? vs[lista]
          .map(
            (f, i) => `
        <tr data-lista="${lista}" data-i="${i}">
          <td><input class="in-num" data-campo="cantidad" inputmode="decimal" value="${texto(f.cantidad)}" aria-label="Cantidad" /></td>
          ${
            tipos.length
              ? `<td>
            <select data-campo="idComplemento" aria-label="Tipo de complemento">
              ${tipos.map((t) => `<option value="${t.id}" ${String(t.id) === String(f.idComplemento) ? 'selected' : ''}>${escapar(t.nombre)} · Bs ${dec(t.precioM3)}/m³</option>`).join('')}
              <option value="" ${f.idComplemento ? '' : 'selected'}>Precio general · Bs ${dec(empPla?.precioM3Plastoformo)}/m³</option>
            </select>
          </td>`
              : ''
          }
          <td><input class="in-num" data-campo="alto" inputmode="decimal" value="${texto(f.alto)}" aria-label="Alto en metros" /></td>
          <td><input class="in-num" data-campo="ancho" inputmode="decimal" value="${texto(f.ancho)}" aria-label="Ancho en metros" /></td>
          <td><input class="in-num" data-campo="largo" inputmode="decimal" value="${texto(f.largo)}" aria-label="Largo en metros" /></td>
          <td class="num" data-out="precio">—</td>
          <td class="num" data-out="subtotal">—</td>
          <td><button type="button" class="icono-boton" data-quitar aria-label="Quitar fila">×</button></td>
        </tr>`,
          )
          .join('')
      : `<tr><td colspan="${tipos.length ? 8 : 7}" class="suave celda-vacia">Sin ${lista === 'plastoformos' ? 'plastoformo' : 'casetones'}.</td></tr>`;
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
        if (tr.dataset.lista === 'viguetas') avisoRango(tr, fila);
        programarCalculo(cuerpo);
      });
    });
    if (tr.dataset.lista === 'viguetas') avisoRango(tr, fila);
    tr.querySelector('[data-quitar]').addEventListener('click', () => {
      vs[tr.dataset.lista].splice(Number(tr.dataset.i), 1);
      pintarFilas(cuerpo);
      programarCalculo(cuerpo, 0);
    });
  });
}

/** Aviso (no bloquea) cuando la medida sale del rango de largo recomendado de la serie. */
function avisoRango(tr, fila) {
  const aviso = tr.querySelector('[data-rango]');
  const inp = tr.querySelector('[data-campo="medida"]');
  if (!aviso) return;
  const serie = empresa(vs.idEmpresaVigueta)?.series.find((s) => s.serie === fila.serie);
  const fuera = fueraDeRango(serie, num(fila.medida));
  aviso.hidden = !fuera;
  aviso.textContent = fuera ? `Fuera de rango (${textoRango(serie)})` : '';
  inp.classList.toggle('in-fuera', fuera);
  inp.title = fuera ? `La serie ${serie.serie} se fabrica de ${textoRango(serie)}` : '';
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
        if (f.idComplemento) v.idComplemento = Number(f.idComplemento);
        mapa.push([lista, i]);
        return [v];
      }
      return [];
    });
  const plastoformos = bloques('plastoformos');
  const casetones = bloques('casetones');

  const s = {
    idCliente: vs.cliente?.id ?? null,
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
        : `${dec(it.cantidad)} u · ${it.complemento ? `${escapar(it.complemento)} · ` : ''}${dec(it.alto, 3)} × ${dec(it.ancho, 3)} × ${dec(it.largo, 3)} m`;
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
    (!c ? 'Agregue al menos un ítem completo.' : null);
  cuerpo.querySelector('#vig-guardar').disabled = !!error;
  const nota = cuerpo.querySelector('#vig-nota');
  nota.textContent = error || 'Listo para guardar.';
  nota.classList.toggle('es-listo', !error);
  nota.classList.toggle('texto-error', !!vs.error);
}

/* ---------------- transporte ---------------- */

function pintarTramosVig(area, cuerpo) {
  pintarTramos(cuerpo.querySelector('#tramos'), vs.transporte, (i) => {
    vs.transporte.splice(i, 1);
    pintarTramosVig(area, cuerpo);
    programarCalculo(cuerpo, 0);
  });
}

let tarifasCache = null;

async function abrirTransporteVig(area, cuerpo) {
  if (!tarifasCache) tarifasCache = await api.get('/tarifas-transporte').catch(() => []);
  abrirTransporte(area.querySelector('#vig-capa'), {
    tarifas: tarifasCache,
    esAdmin,
    volverA: cuerpo.querySelector('#btn-transporte'),
    alAgregar: (tramo) => {
      vs.transporte.push(tramo);
      pintarTramosVig(area, cuerpo);
      programarCalculo(cuerpo, 0);
      notificar('Transporte agregado; precios recalculados');
    },
  });
}

/* ---------------- guardar ---------------- */

async function guardar(area, cuerpo) {
  const { s } = solicitud();
  const btn = cuerpo.querySelector('#vig-guardar');
  btn.disabled = true;
  btn.textContent = 'Guardando…';
  try {
    const modificada = !!vs.modificando;
    vs.guardada = modificada
      ? await api.put(`/cotizaciones/viguetas/${vs.modificando.id}`, s)
      : await api.post('/cotizaciones/viguetas', s);
    vs.guardada.fueModificada = modificada;
    vs.modificando = null;
    notificar(`Cotización ${vs.guardada.nroCotizacion} ${modificada ? 'actualizada' : 'guardada'}`);
    pintar(area);
  } catch (e) {
    notificar(e.message, 'error', 6000);
    btn.textContent = vs.modificando ? 'Guardar cambios' : 'Guardar cotización';
    btn.disabled = false;
  }
}

function pintarGuardada(area, cuerpo) {
  const c = vs.guardada;
  cuerpo.innerHTML = `
    <section class="tarjeta exito aparece">
      <div class="exito__icono" aria-hidden="true">✓</div>
      <h2 class="exito__titulo">Cotización ${escapar(c.nroCotizacion)} ${c.fueModificada ? 'actualizada' : 'guardada'}</h2>
      <p class="exito__sub">${c.cliente ? escapar(c.cliente.nombre) : 'Sin cliente'} · ${c.calculo.items.length} ítems · válida hasta el ${fechaHoraCorta(c.validaHasta)}</p>
      <p class="exito__total">${bs(c.calculo.precioFinal)}</p>
      ${esAdmin ? `<p class="exito__sub">Ganancia estimada <strong>${bs(c.calculo.ganancia)}</strong> · Adelanto a fábrica ${bs(c.calculo.adelantoFabrica)}</p>` : ''}
      <div class="exito__acciones">
        <button type="button" class="boton" id="g-pdf">${icono('reportes', 'ico ico--sm')} Descargar PDF</button>
        ${c.cliente ? `<button type="button" class="boton boton--sec" id="g-pedido">${icono('pedido', 'ico ico--sm')} Solicitar pedido</button>` : ''}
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
  cuerpo.querySelector('#g-pedido')?.addEventListener('click', async () => {
    try {
      const p = await api.post('/pedidos', { idCotizacion: c.id });
      notificar(`Pedido ${p.pedido.nroPedido} solicitado`);
      vs = estadoInicial();
      navegacion.pedidoAbrir = p.pedido.id;
      window.location.hash = '#/pedidos';
    } catch (e) {
      notificar(e.message, 'error', 6000);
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
              <label>${e.complementos?.length ? 'Precio general m³' : 'Precio m³ plastoformo'}<span class="campo-num"><input data-p="precioM3Plastoformo" inputmode="decimal" ${ro} value="${texto(e.precioM3Plastoformo)}" /><span class="campo-num__sufijo">Bs</span></span></label>
              <label>Desc. plastoformo<span class="campo-num"><input data-p="descuentoPlastoformo" inputmode="decimal" ${ro} value="${texto(r2(e.descuentoPlastoformo * 100))}" /><span class="campo-num__sufijo">%</span></span></label>
              ${esAdmin ? '<button type="button" class="boton boton--sm" data-guardar-emp>Guardar</button>' : ''}
            </div>
            ${
              e.series.length
                ? `<table class="tabla tabla--compacta">
                    <thead><tr><th>Serie</th><th>Aceros</th>${e.series.some((s) => textoRango(s)) ? '<th>Rango</th>' : ''}<th class="num">Precio / m</th>${esAdmin ? '<th></th>' : ''}</tr></thead>
                    <tbody>
                      ${e.series
                        .map(
                          (s) => `
                        <tr data-serie="${s.id}">
                          <th scope="row">${escapar(s.serie)}</th>
                          <td class="suave">${s.aceros ?? '—'}</td>
                          ${e.series.some((x) => textoRango(x)) ? `<td class="suave">${textoRango(s) || '—'}</td>` : ''}
                          <td class="num"><input class="in-num" data-s="precioMetro" inputmode="decimal" ${ro} value="${texto(s.precioMetro)}" aria-label="Precio por metro ${escapar(s.serie)}" /></td>
                          ${esAdmin ? '<td><button type="button" class="boton boton--sec boton--sm" data-guardar-serie>Guardar</button></td>' : ''}
                        </tr>`,
                        )
                        .join('')}
                    </tbody>
                  </table>`
                : '<p class="suave">Sin series de viguetas registradas.</p>'
            }
            ${
              e.complementos?.length
                ? `<table class="tabla tabla--compacta">
                    <thead><tr><th>Complemento</th><th class="num">Precio / m³</th><th class="num">Descuento</th><th class="num">Con descuento</th>${esAdmin ? '<th></th>' : ''}</tr></thead>
                    <tbody>
                      ${e.complementos
                        .map(
                          (t) => `
                        <tr data-complemento="${t.id}">
                          <th scope="row">${escapar(t.nombre)}</th>
                          <td class="num"><input class="in-num" data-c="precioM3" inputmode="decimal" ${ro} value="${texto(t.precioM3)}" aria-label="Precio por m³ ${escapar(t.nombre)}" /></td>
                          <td class="num"><span class="campo-num"><input class="in-num" data-c="descuento" inputmode="decimal" ${ro} value="${texto(Math.round(t.descuento * 1e6) / 1e4)}" aria-label="Descuento ${escapar(t.nombre)}" /><span class="campo-num__sufijo">%</span></span></td>
                          <td class="num suave">${bs(t.precioM3 * (1 - t.descuento))}</td>
                          ${esAdmin ? '<td><button type="button" class="boton boton--sec boton--sm" data-guardar-complemento>Guardar</button></td>' : ''}
                        </tr>`,
                        )
                        .join('')}
                    </tbody>
                  </table>`
                : ''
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
  capa.querySelectorAll('[data-guardar-complemento]').forEach((b) =>
    b.addEventListener('click', async () => {
      const tr = b.closest('[data-complemento]');
      const precioM3 = num(tr.querySelector('[data-c="precioM3"]').value);
      const descuento = num(tr.querySelector('[data-c="descuento"]').value) / 100;
      if (!(precioM3 > 0) || Number.isNaN(descuento) || descuento < 0 || descuento > 1) {
        notificar('Revise los valores: precio mayor que cero y descuento entre 0 y 100 %', 'error');
        return;
      }
      try {
        await api.put(`/viguetas/complementos/${tr.dataset.complemento}`, { precioM3, descuento });
        catalogo = await api.get('/viguetas/catalogo');
        notificar(`Precio de ${tr.querySelector('th').textContent} actualizado`);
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
