// Transporte compartido por el cotizador y la cotización de viguetas.
//  - Interno por km (igual que el servidor): km × 2 × (precio combustible ÷ km por litro + mantenimiento por km).
//  - Interno por monto.
//  - Externo: tarifa fija del destino, editable; mínimo Bs 800 (solo el administrador puede bajarlo).
import { bs, escapar } from './formato.js';

const CLAVE = 'triguero.transporte';
export const MINIMO_EXTERNO = 800;

const num = (v) => {
  const t = String(v ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};
const r2 = (n) => Math.round(n * 100) / 100;
const dec = (v, max = 2) => new Intl.NumberFormat('es-BO', { maximumFractionDigits: max }).format(Number(v) || 0);
const texto = (v) => (v === null || v === undefined || Number.isNaN(v) ? '' : String(v).replace('.', ','));

export function costoTransporte({ km, precioCombustible, rendimientoKmLitro, mantenimientoKm }) {
  if (!(km > 0) || !(precioCombustible > 0) || !(rendimientoKmLitro > 0)) return NaN;
  const porKm = Math.round((precioCombustible / rendimientoKmLitro) * 1e6) / 1e6 + (mantenimientoKm || 0);
  return r2(km * 2 * porKm);
}

export const montoTramo = (t) => (t.modo === 'CALCULADO' ? costoTransporte(t) : Number(t.monto) || 0);
export const totalTransporte = (tramos) => r2(tramos.reduce((s, t) => s + (montoTramo(t) || 0), 0));

/** Lista de tramos agregados, con botón para quitar cada uno. */
export function pintarTramos(ul, tramos, alQuitar) {
  if (!tramos.length) {
    ul.innerHTML = '<li class="tramos__vacio">Sin transporte. Use el botón para calcularlo o ingresarlo.</li>';
    return;
  }
  ul.innerHTML = tramos
    .map((t, i) => {
      const detalle =
        t.modo === 'CALCULADO'
          ? `Interno · ${dec(t.km)} km × 2 × (Bs ${dec(t.precioCombustible)} ÷ ${dec(t.rendimientoKmLitro)} km/l + Bs ${dec(t.mantenimientoKm || 0)}/km)`
          : t.modo === 'EXTERNO'
            ? 'Externo · tarifa fija por destino'
            : 'Interno · monto manual';
      return `
      <li class="tramo">
        <div class="tramo__texto">
          <strong>${escapar(t.descripcion || 'Transporte')}</strong>
          <small>${detalle}</small>
        </div>
        <span class="tramo__monto">${bs(montoTramo(t))}</span>
        <button type="button" class="icono-boton" data-quitar-tramo="${i}" aria-label="Quitar transporte">×</button>
      </li>`;
    })
    .join('');
  ul.querySelectorAll('[data-quitar-tramo]').forEach((b) => b.addEventListener('click', () => alQuitar(Number(b.dataset.quitarTramo))));
}

/** Abre el cuadro "Agregar transporte" dentro de `capa`; al confirmar llama a alAgregar(tramo). */
export function abrirTransporte(capa, { alAgregar, volverA, tarifas = [], esAdmin = false }) {
  const previo = JSON.parse(localStorage.getItem(CLAVE) || '{}');
  capa.innerHTML = `
    <div class="cortina" data-cerrar></div>
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="tr-titulo">
      <header class="modal__cab">
        <h2 id="tr-titulo">Agregar transporte</h2>
        <button type="button" class="icono-boton" data-cerrar aria-label="Cerrar">×</button>
      </header>
      <div class="segmentado segmentado--bloque" role="tablist">
        <button type="button" role="tab" data-modo="CALCULADO" class="es-activo" aria-selected="true">Interno · km</button>
        <button type="button" role="tab" data-modo="MANUAL" aria-selected="false">Interno · monto</button>
        <button type="button" role="tab" data-modo="EXTERNO" aria-selected="false" ${tarifas.length ? '' : 'disabled title="No hay tarifas registradas"'}>Externo</button>
      </div>
      <form class="modal__cuerpo" id="form-tr" novalidate>
        <label data-solo-interno>Destino o descripción<input name="descripcion" maxlength="80" placeholder="Ej. Coroico" /></label>
        <div data-panel="EXTERNO" hidden>
          <div class="rejilla-transporte">
            <label>Destino
              <select name="idTarifa">
                ${tarifas.map((t) => `<option value="${t.id}" data-monto="${t.monto}">${escapar(t.destino)} — ${bs(t.monto)}</option>`).join('')}
              </select>
            </label>
            <label>Monto a cobrar<span class="campo-num"><input name="montoExterno" inputmode="decimal" /><span class="campo-num__sufijo">Bs</span></span></label>
          </div>
          <p class="suave nota-tarifa">${esAdmin ? `Tarifa editable. Como administrador puede fijar un monto menor a ${bs(MINIMO_EXTERNO)}.` : `Tarifa editable; el mínimo es ${bs(MINIMO_EXTERNO)}.`}</p>
        </div>
        <div data-panel="CALCULADO" class="rejilla-transporte">
          <label>Distancia (solo ida)<span class="campo-num"><input name="km" inputmode="decimal" /><span class="campo-num__sufijo">km</span></span></label>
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
      idTarifa: d.idTarifa ? Number(d.idTarifa) : null,
      destino: form.querySelector('[name="idTarifa"]')?.selectedOptions[0]?.textContent.split(' — ')[0] || null,
      montoExterno: num(d.montoExterno),
    };
  };
  const tarifaSel = () => tarifas.find((t) => t.id === Number(form.querySelector('[name="idTarifa"]')?.value));
  const minimoExterno = () => (esAdmin ? 0.01 : MINIMO_EXTERNO);
  const sel = form.querySelector('[name="idTarifa"]');
  if (sel) {
    const ponerMonto = () => {
      form.querySelector('[name="montoExterno"]').value = texto(tarifaSel()?.monto);
    };
    sel.addEventListener('change', () => {
      ponerMonto();
      vista();
    });
    ponerMonto();
  }
  const vista = () => {
    const d = leer();
    if (modo === 'MANUAL') {
      formula.innerHTML =
        d.monto >= 0 ? `<span>Transporte</span><strong>${bs(d.monto)}</strong>` : '<span class="suave">Ingrese el monto.</span>';
      return;
    }
    if (modo === 'EXTERNO') {
      const bajo = d.montoExterno < minimoExterno();
      formula.innerHTML = Number.isNaN(d.montoExterno)
        ? '<span class="suave">Ingrese el monto.</span>'
        : `<span>Externo · ${escapar(d.destino || '')}${bajo ? ` <span class="texto-error">(mínimo ${bs(MINIMO_EXTERNO)})</span>` : ''}</span><strong>${bs(d.montoExterno)}</strong>`;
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
      capa.querySelector('[data-solo-interno]').hidden = modo === 'EXTERNO';
      err.hidden = true;
      vista();
      form.querySelector(modo === 'MANUAL' ? '[name="monto"]' : modo === 'EXTERNO' ? '[name="montoExterno"]' : '[name="km"]').focus();
    }),
  );
  form.addEventListener('input', vista);
  const cerrar = () => {
    capa.innerHTML = '';
    document.removeEventListener('keydown', esc);
    volverA?.focus();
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
    if (modo === 'EXTERNO') {
      if (!d.idTarifa) {
        err.textContent = 'Seleccione el destino.';
        err.hidden = false;
        return;
      }
      if (Number.isNaN(d.montoExterno) || d.montoExterno < minimoExterno()) {
        err.textContent = esAdmin ? 'Ingrese un monto mayor que cero.' : `El transporte externo no puede ser menor a ${bs(MINIMO_EXTERNO)}.`;
        err.hidden = false;
        return;
      }
      tramo = { modo, idTarifa: d.idTarifa, descripcion: d.destino, monto: r2(d.montoExterno) };
    } else if (modo === 'MANUAL') {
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
        CLAVE,
        JSON.stringify({ precioCombustible: d.precioCombustible, rendimientoKmLitro: d.rendimientoKmLitro, mantenimientoKm: d.mantenimientoKm }),
      );
    }
    cerrar();
    alAgregar(tramo);
  });
  vista();
  form.querySelector('[name="descripcion"]').focus();
}
