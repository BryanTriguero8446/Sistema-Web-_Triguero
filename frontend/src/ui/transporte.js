// Calculadora de transporte compartida por el cotizador y la cotización de viguetas.
// Fórmula (igual que el servidor): km × 2 × (precio combustible ÷ km por litro + mantenimiento por km).
import { bs, escapar } from './formato.js';

const CLAVE = 'triguero.transporte';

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
          ? `${dec(t.km)} km × 2 × (Bs ${dec(t.precioCombustible)} ÷ ${dec(t.rendimientoKmLitro)} km/l + Bs ${dec(t.mantenimientoKm || 0)}/km)`
          : 'Monto manual';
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
export function abrirTransporte(capa, { alAgregar, volverA }) {
  const previo = JSON.parse(localStorage.getItem(CLAVE) || '{}');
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
        <label>Destino o descripción<input name="descripcion" maxlength="80" placeholder="Ej. Coroico" /></label>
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
    };
  };
  const vista = () => {
    const d = leer();
    if (modo === 'MANUAL') {
      formula.innerHTML =
        d.monto >= 0 ? `<span>Transporte</span><strong>${bs(d.monto)}</strong>` : '<span class="suave">Ingrese el monto.</span>';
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
      err.hidden = true;
      vista();
      form.querySelector(modo === 'MANUAL' ? '[name="monto"]' : '[name="km"]').focus();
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
