// Costos y precios (solo administrador):
//  - Precio actual de cada artículo según el costo promedio ponderado (RN-06):
//    max(costo promedio, costo de reposición) × (1 + margen). Se aprueba por
//    producto o en bloque y queda en el historial de precios.
//  - Tarifas fijas de transporte externo (mínimo Bs 800).
import { api } from '../api/http.js';
import { notificar } from '../ui/notificacion.js';
import { icono } from '../ui/iconos.js';
import { bs, cantidad, escapar } from '../ui/formato.js';

let pestana = 'precios';
const num = (v) => {
  const n = Number(String(v ?? '').trim().replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

export function vistaPrecios(area) {
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Costos y precios</h1>
          <p class="modulo__sub">Actualice los precios con el costo promedio ponderado del inventario y mantenga las tarifas de transporte externo.</p>
        </div>
        <div class="segmentado" role="tablist">
          <button type="button" role="tab" data-p="precios">Precios de artículos</button>
          <button type="button" role="tab" data-p="tarifas">Transporte externo</button>
        </div>
      </header>
      <div id="pr-cuerpo"></div>
    </section>`;
  const tabs = area.querySelectorAll('[data-p]');
  const mostrar = (p) => {
    pestana = p;
    tabs.forEach((t) => {
      t.classList.toggle('es-activo', t.dataset.p === p);
      t.setAttribute('aria-selected', String(t.dataset.p === p));
    });
    if (p === 'precios') precios(area);
    else tarifas(area);
  };
  tabs.forEach((t) => t.addEventListener('click', () => mostrar(t.dataset.p)));
  mostrar(pestana);
}

/* ---------------- precios por promedio ponderado ---------------- */

async function precios(area) {
  const cuerpo = area.querySelector('#pr-cuerpo');
  cuerpo.innerHTML = '<div class="tarjeta es-cargando"><span class="hueso"></span><span class="hueso"></span></div>';
  let lista;
  try {
    lista = await api.get('/precios/sugeridos');
  } catch (e) {
    cuerpo.innerHTML = `<div class="tarjeta vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  const conCambio = lista.filter((p) => Number(p.diferencia) !== 0);
  cuerpo.innerHTML = `
    <section class="tarjeta aparece">
      <header class="tarjeta__cab">
        <div>
          <h2 class="tarjeta__titulo">Precio actual por costo promedio ponderado</h2>
          <p class="tarjeta__sub">Precio actual = mayor entre costo promedio y costo de reposición × (1 + margen). ${conCambio.length} de ${lista.length} artículos tienen un precio desactualizado.</p>
        </div>
        <button type="button" class="boton" id="pr-aplicar" disabled>Actualizar seleccionados</button>
      </header>
      <div class="tabla-env">
        <table class="tabla">
          <thead><tr>
            <th scope="col"><input type="checkbox" id="pr-todos" aria-label="Seleccionar todos los que cambian" /></th>
            <th scope="col">Artículo</th><th scope="col" class="num">Stock</th><th scope="col" class="num">Costo promedio</th>
            <th scope="col" class="num">Reposición</th><th scope="col" class="num">Margen</th>
            <th scope="col" class="num">Precio vigente</th><th scope="col" class="num">Precio actual</th><th scope="col" class="num">Diferencia</th>
          </tr></thead>
          <tbody>
            ${lista
              .map((p) => {
                const dif = Number(p.diferencia);
                return `
              <tr>
                <td>${dif !== 0 ? `<input type="checkbox" data-id="${p.id}" aria-label="Actualizar ${escapar(p.nombre)}" />` : ''}</td>
                <th scope="row">${escapar(p.nombre)}<small class="suave bloque mono">${escapar(p.codigo)}</small></th>
                <td class="num">${cantidad(p.stock)} ${escapar(p.unidad)}</td>
                <td class="num">${bs(p.costoPromedio)}</td>
                <td class="num suave">${p.costoReposicion ? bs(p.costoReposicion) : '—'}</td>
                <td class="num">${cantidad(p.margen)} %</td>
                <td class="num">${bs(p.precioVigente)}</td>
                <td class="num"><strong>${bs(p.precioActual)}</strong></td>
                <td class="num ${dif > 0 ? 'dif-sube' : dif < 0 ? 'dif-baja' : 'suave'}">${dif === 0 ? 'Al día' : `${dif > 0 ? '+' : '−'}${bs(Math.abs(dif))}`}</td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </section>`;
  const boton = cuerpo.querySelector('#pr-aplicar');
  const marcas = () => [...cuerpo.querySelectorAll('[data-id]')];
  const actualizar = () => {
    const n = marcas().filter((c) => c.checked).length;
    boton.disabled = n === 0;
    boton.textContent = n ? `Actualizar ${n} ${n === 1 ? 'precio' : 'precios'}` : 'Actualizar seleccionados';
  };
  cuerpo.querySelector('#pr-todos').addEventListener('change', (e) => {
    marcas().forEach((c) => (c.checked = e.target.checked));
    actualizar();
  });
  marcas().forEach((c) => c.addEventListener('change', actualizar));
  boton.addEventListener('click', async () => {
    const ids = marcas().filter((c) => c.checked).map((c) => Number(c.dataset.id));
    try {
      const r = await api.post('/precios/aprobar', { ids });
      notificar(`${r.actualizados} ${r.actualizados === 1 ? 'precio actualizado' : 'precios actualizados'} al costo promedio ponderado`);
      precios(area);
    } catch (e) {
      notificar(e.message, 'error');
    }
  });
}

/* ---------------- tarifas de transporte externo ---------------- */

async function tarifas(area) {
  const cuerpo = area.querySelector('#pr-cuerpo');
  let lista;
  try {
    lista = await api.get('/tarifas-transporte?todas=true');
  } catch (e) {
    cuerpo.innerHTML = `<div class="tarjeta vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  cuerpo.innerHTML = `
    <section class="tarjeta aparece">
      <header class="tarjeta__cab">
        <div>
          <h2 class="tarjeta__titulo">Tarifas de transporte externo</h2>
          <p class="tarjeta__sub">Tarifa fija por destino, mínimo ${bs(800)}. Al cotizar se puede cambiar el monto; solo el administrador puede bajar de ${bs(800)}.</p>
        </div>
      </header>
      <form class="tarifa-nueva" id="t-nueva" novalidate>
        <input name="destino" maxlength="80" placeholder="Nuevo destino (ej. Coripata)" aria-label="Destino" />
        <span class="campo-num"><input name="monto" inputmode="decimal" placeholder="800" aria-label="Monto" /><span class="campo-num__sufijo">Bs</span></span>
        <button type="submit" class="boton boton--sm">${icono('mas', 'ico ico--xs')} Agregar</button>
      </form>
      <div class="tabla-env">
        <table class="tabla tabla--compacta">
          <thead><tr><th scope="col">Destino</th><th scope="col" class="num">Tarifa</th><th scope="col">Activa</th><th scope="col"></th></tr></thead>
          <tbody>
            ${
              lista.length
                ? lista
                    .map(
                      (t) => `
              <tr data-t="${t.id}" class="${t.activo ? '' : 'fila-inactiva'}">
                <th scope="row"><input class="in-texto" data-c="destino" value="${escapar(t.destino)}" aria-label="Destino" /></th>
                <td class="num"><span class="campo-num"><input class="in-num" data-c="monto" inputmode="decimal" value="${String(t.monto).replace('.', ',')}" aria-label="Tarifa de ${escapar(t.destino)}" /><span class="campo-num__sufijo">Bs</span></span></td>
                <td><input type="checkbox" data-c="activo" ${t.activo ? 'checked' : ''} aria-label="Tarifa activa" /></td>
                <td><button type="button" class="boton boton--sec boton--sm" data-guardar>Guardar</button></td>
              </tr>`,
                    )
                    .join('')
                : '<tr><td colspan="4" class="suave celda-vacia">Sin tarifas registradas.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </section>`;
  const guardar = async (id, destino, monto, activo) => {
    if (!destino.trim()) return notificar('Indique el destino', 'error');
    if (!(monto >= 800)) return notificar('La tarifa debe ser de al menos Bs 800', 'error');
    try {
      if (id) await api.put(`/tarifas-transporte/${id}`, { destino, monto, activo });
      else await api.post('/tarifas-transporte', { destino, monto });
      notificar(`Tarifa ${destino} guardada`);
      tarifas(area);
    } catch (e) {
      notificar(e.message, 'error');
    }
  };
  cuerpo.querySelector('#t-nueva').addEventListener('submit', (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    guardar(null, d.destino, num(d.monto));
  });
  cuerpo.querySelectorAll('[data-guardar]').forEach((b) =>
    b.addEventListener('click', () => {
      const tr = b.closest('[data-t]');
      const v = (c) => tr.querySelector(`[data-c="${c}"]`);
      guardar(Number(tr.dataset.t), v('destino').value, num(v('monto').value), v('activo').checked);
    }),
  );
}
