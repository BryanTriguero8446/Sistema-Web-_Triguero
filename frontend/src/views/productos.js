// Productos (solo administrador): alta y edición del catálogo.
// El stock y el costo promedio (CPP) no se editan aquí: cambian con los
// movimientos de inventario (compras, ventas, ajustes) y se ven en el Kardex.
import { api } from '../api/http.js';
import { notificar } from '../ui/notificacion.js';
import { icono } from '../ui/iconos.js';
import { bs, cantidad, escapar } from '../ui/formato.js';
import { abrirModal, ErrorFormulario, numero } from '../ui/modal.js';
import { navegacion } from './navegacionCotizador.js';

const TAM = 20;
const MEDIDAS = { '': 'Por unidad', M2: 'Por metro cuadrado (m²)', ML: 'Por metro lineal (ml)' };
const estado = { q: '', categoria: '', stockMinimo: false, inactivos: false, pagina: 0 };
let catalogos = null;

const r2 = (n) => Math.round(n * 100) / 100;
const coma = (v) => (v === null || v === undefined || v === '' ? '' : String(v).replace('.', ','));
/** Precio sugerido: el mayor entre CPP y costo de reposición, más el margen. */
const sugerido = (cpp, repo, margen) => r2(Math.max(Number(cpp) || 0, Number(repo) || 0) * (1 + (Number(margen) || 0) / 100));

export async function vistaProductos(area) {
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Productos</h1>
          <p class="modulo__sub">Catálogo con margen de utilidad, stock mínimo y rendimiento para cotizar por m² o ml.</p>
        </div>
        <div class="modulo__acciones">
          <button type="button" class="boton" id="pr-nuevo">${icono('mas', 'ico ico--sm')} Nuevo producto</button>
        </div>
      </header>
      <section class="tarjeta aparece" style="--i:1">
        <div class="filtros">
          <input type="search" class="filtros__buscar" id="pr-q" placeholder="Buscar por nombre, código o marca…" aria-label="Buscar producto" value="${escapar(estado.q)}" />
          <select id="pr-cat" aria-label="Categoría" class="filtros__select"><option value="">Todas las categorías</option></select>
          <div class="chips" role="group" aria-label="Filtro de stock">
            <button type="button" class="chip ${estado.stockMinimo ? '' : 'es-activo'}" data-stock="0">Todos</button>
            <button type="button" class="chip ${estado.stockMinimo ? 'es-activo' : ''}" data-stock="1">${icono('alerta', 'ico ico--xs')} En stock mínimo</button>
          </div>
          <label class="casilla"><input type="checkbox" id="pr-inactivos" ${estado.inactivos ? 'checked' : ''} /> Ver inactivos</label>
        </div>
        <div id="pr-tabla"></div>
      </section>
      <div id="pr-capa"></div>
    </section>`;

  let t;
  area.querySelector('#pr-q').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => {
      estado.q = e.target.value;
      estado.pagina = 0;
      cargar(area);
    }, 250);
  });
  area.querySelector('#pr-cat').addEventListener('change', (e) => {
    estado.categoria = e.target.value;
    estado.pagina = 0;
    cargar(area);
  });
  area.querySelectorAll('[data-stock]').forEach((b) =>
    b.addEventListener('click', () => {
      estado.stockMinimo = b.dataset.stock === '1';
      estado.pagina = 0;
      area.querySelectorAll('[data-stock]').forEach((x) => x.classList.toggle('es-activo', x === b));
      cargar(area);
    }),
  );
  area.querySelector('#pr-inactivos').addEventListener('change', (e) => {
    estado.inactivos = e.target.checked;
    estado.pagina = 0;
    cargar(area);
  });
  area.querySelector('#pr-nuevo').addEventListener('click', () => formulario(area, null));

  try {
    if (!catalogos) {
      const [categorias, unidades] = await Promise.all([api.get('/categorias'), api.get('/unidades')]);
      catalogos = { categorias, unidades };
    }
    area.querySelector('#pr-cat').insertAdjacentHTML(
      'beforeend',
      catalogos.categorias.map((c) => `<option value="${c.id}" ${String(c.id) === estado.categoria ? 'selected' : ''}>${escapar(c.nombre)}</option>`).join(''),
    );
  } catch (e) {
    notificar(e.message, 'error');
  }
  cargar(area);
}

async function cargar(area) {
  const cont = area.querySelector('#pr-tabla');
  cont.innerHTML = '<div class="es-cargando" style="padding:1rem 0"><span class="hueso"></span><span class="hueso"></span></div>';
  const qs = new URLSearchParams({ pagina: estado.pagina, tamanio: TAM, inactivos: estado.inactivos, stockMinimo: estado.stockMinimo });
  if (estado.q.trim()) qs.set('q', estado.q.trim());
  if (estado.categoria) qs.set('categoria', estado.categoria);
  let r;
  try {
    r = await api.get(`/productos/gestion?${qs}`);
  } catch (e) {
    cont.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  if (!r.contenido.length) {
    cont.innerHTML = `<div class="vacio"><p>${estado.q || estado.categoria || estado.stockMinimo ? 'No hay productos con esos filtros.' : 'El catálogo está vacío.'}</p></div>`;
    return;
  }
  const paginas = Math.ceil(r.total / TAM);
  cont.innerHTML = `
    <div class="tabla-env">
      <table class="tabla">
        <thead><tr>
          <th scope="col">Producto</th><th scope="col">Categoría</th><th scope="col" class="num">Stock</th>
          <th scope="col" class="num">CPP</th><th scope="col" class="num">Margen</th><th scope="col" class="num">Precio de venta</th>
          <th scope="col"><span class="sr">Acciones</span></th>
        </tr></thead>
        <tbody>
          ${r.contenido
            .map((p) => {
              const bajo = Number(p.stockMinimo) > 0 && Number(p.stockActual) <= Number(p.stockMinimo);
              return `
            <tr class="${p.activo ? '' : 'fila-inactiva'}">
              <th scope="row">
                ${escapar(p.nombre)}
                ${p.tipoMedida && p.tipoMedida !== 'UNIDAD' ? `<span class="etiqueta">por ${p.tipoMedida === 'M2' ? 'm²' : 'ml'}</span>` : ''}
                ${p.afectadoTc ? '<span class="etiqueta" title="Su costo depende del tipo de cambio">USD</span>' : ''}
                <small class="suave bloque mono">${escapar(p.codigo)}${p.marca ? ` · ${escapar(p.marca)}` : ''}</small>
              </th>
              <td>${escapar(p.categoria)}</td>
              <td class="num ${bajo ? 'texto-peligro' : ''}"><strong>${cantidad(p.stockActual)}</strong> ${escapar(p.unidad)}<small class="suave bloque">mín. ${cantidad(p.stockMinimo)}</small></td>
              <td class="num">${bs(p.costoPromedio)}</td>
              <td class="num">${cantidad(p.margenUtilidad)} %</td>
              <td class="num"><strong>${bs(p.precioVenta)}</strong></td>
              <td class="acciones">
                <div class="acciones__grupo">
                  <button type="button" class="boton boton--sec boton--sm" data-kardex="${p.id}" title="Ver Kardex">${icono('kardex', 'ico ico--xs')}<span class="sr">Kardex</span></button>
                  <button type="button" class="boton boton--sec boton--sm" data-editar="${p.id}">${icono('editar', 'ico ico--xs')} Editar</button>
                </div>
              </td>
            </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>
    ${
      paginas > 1
        ? `<div class="paginacion">
            <span class="suave">${r.total} productos</span>
            <div class="paginacion__botones">
              <button type="button" class="boton boton--sec boton--sm" data-pag="-1" ${estado.pagina === 0 ? 'disabled' : ''}>Anterior</button>
              <span>Página ${estado.pagina + 1} de ${paginas}</span>
              <button type="button" class="boton boton--sec boton--sm" data-pag="1" ${estado.pagina >= paginas - 1 ? 'disabled' : ''}>Siguiente</button>
            </div>
          </div>`
        : `<p class="paginacion suave">${r.total} ${r.total === 1 ? 'producto' : 'productos'}</p>`
    }`;
  cont.querySelectorAll('[data-editar]').forEach((b) =>
    b.addEventListener('click', () => formulario(area, r.contenido.find((p) => String(p.id) === b.dataset.editar))),
  );
  cont.querySelectorAll('[data-kardex]').forEach((b) =>
    b.addEventListener('click', () => {
      const p = r.contenido.find((x) => String(x.id) === b.dataset.kardex);
      navegacion.kardexProducto = { id: p.id, nombre: p.nombre, codigo: p.codigo };
      window.location.hash = '#/kardex';
    }),
  );
  cont.querySelectorAll('[data-pag]').forEach((b) =>
    b.addEventListener('click', () => {
      estado.pagina = Math.min(paginas - 1, Math.max(0, estado.pagina + Number(b.dataset.pag)));
      cargar(area);
    }),
  );
}

function formulario(area, p) {
  const nuevo = !p;
  const cats = catalogos?.categorias || [];
  const unis = catalogos?.unidades || [];
  const medida = p?.tipoMedida && p.tipoMedida !== 'UNIDAD' ? p.tipoMedida : '';
  const { form } = abrirModal(area.querySelector('#pr-capa'), {
    titulo: nuevo ? 'Nuevo producto' : `Editar · ${p.codigo}`,
    boton: nuevo ? 'Registrar producto' : 'Guardar cambios',
    ancha: true,
    cuerpo: `
      <div class="rejilla-transporte">
        <label>Código *<input name="codigo" maxlength="20" required class="mono" value="${escapar(p?.codigo || '')}" placeholder="CEM-IP30" /></label>
        <label>Marca<input name="marca" maxlength="60" value="${escapar(p?.marca || '')}" /></label>
        <label class="rejilla-pago__ancho">Nombre *<input name="nombre" maxlength="150" required value="${escapar(p?.nombre || '')}" /></label>
        <label>Categoría *
          <select name="idCategoria">${cats.map((c) => `<option value="${c.id}" ${p?.idCategoria === c.id ? 'selected' : ''}>${escapar(c.nombre)}</option>`).join('')}</select>
        </label>
        <label>Unidad de venta *
          <select name="idUnidad">${unis.map((u) => `<option value="${u.id}" ${p?.idUnidad === u.id ? 'selected' : ''}>${escapar(u.nombre)}${u.abreviatura ? ` (${escapar(u.abreviatura)})` : ''}</option>`).join('')}</select>
        </label>
      </div>

      <fieldset class="grupo-campos">
        <legend>Precio e inventario</legend>
        <div class="rejilla-transporte">
          <label>Margen de utilidad *<span class="campo-num"><input name="margenUtilidad" inputmode="decimal" value="${coma(p?.margenUtilidad ?? 20)}" /><span class="campo-num__sufijo">%</span></span></label>
          <label>Precio de venta *
            <span class="campo-num"><input name="precioVenta" inputmode="decimal" value="${coma(p?.precioVenta ?? '')}" /><span class="campo-num__sufijo">Bs</span></span>
            <button type="button" class="enlace enlace--boton" id="pr-sugerir"></button>
          </label>
          <label>Stock mínimo<span class="campo-num"><input name="stockMinimo" inputmode="decimal" value="${coma(p?.stockMinimo ?? 0)}" /><span class="campo-num__sufijo" data-uni></span></span></label>
          <label>Moneda de referencia
            <select name="monedaReferencia">
              <option value="BOB" ${p?.monedaReferencia !== 'USD' ? 'selected' : ''}>Bolivianos (BOB)</option>
              <option value="USD" ${p?.monedaReferencia === 'USD' ? 'selected' : ''}>Dólares (USD)</option>
            </select>
          </label>
        </div>
        <label class="casilla"><input type="checkbox" name="afectadoTc" ${p?.afectadoTc ? 'checked' : ''} /> Su costo depende del tipo de cambio (producto importado)</label>
        ${
          nuevo
            ? `<div class="rejilla-transporte">
                <label>Stock inicial<span class="campo-num"><input name="stockInicial" inputmode="decimal" placeholder="0" /><span class="campo-num__sufijo" data-uni></span></span></label>
                <label>Costo unitario inicial<span class="campo-num"><input name="costoInicial" inputmode="decimal" placeholder="0,00" /><span class="campo-num__sufijo">Bs</span></span></label>
              </div>
              <p class="nota-campo">El stock inicial se registra en el Kardex como «Inventario inicial» y fija el costo promedio.</p>`
            : `<p class="nota-campo">Stock actual <strong>${cantidad(p.stockActual)} ${escapar(p.unidad)}</strong> · CPP <strong>${bs(p.costoPromedio)}</strong> · reposición ${bs(p.costoReposicion)}. El stock y el costo cambian con compras, ventas y ajustes.</p>`
        }
      </fieldset>

      <fieldset class="grupo-campos">
        <legend>Cotización por medida</legend>
        <div class="rejilla-transporte">
          <label>Forma de cotizar
            <select name="tipoMedida">${Object.entries(MEDIDAS).map(([v, t]) => `<option value="${v}" ${medida === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
          </label>
          <label>Rendimiento<span class="campo-num"><input name="rendimiento" inputmode="decimal" value="${coma(p?.rendimiento ?? '')}" /><span class="campo-num__sufijo" id="pr-rend-suf"></span></span></label>
        </div>
        <p class="nota-campo" id="pr-rend-nota"></p>
      </fieldset>
      ${nuevo ? '' : `<label class="casilla"><input type="checkbox" name="activo" ${p.activo ? 'checked' : ''} /> Producto activo (se puede cotizar y vender)</label>`}`,
    enviar: async (d) => {
      const margen = numero(d.margenUtilidad);
      const precio = numero(d.precioVenta);
      const minimo = numero(d.stockMinimo) ?? 0;
      const rend = d.tipoMedida ? numero(d.rendimiento) : null;
      const stockIni = nuevo ? numero(d.stockInicial) : null;
      const costoIni = nuevo ? numero(d.costoInicial) : null;
      if (!/^[A-Za-z0-9.\-]{2,20}$/.test(d.codigo.trim())) throw new ErrorFormulario('Código: 2 a 20 caracteres (letras, números, punto o guion).');
      if (!d.nombre.trim()) throw new ErrorFormulario('Ingrese el nombre del producto.');
      if (margen === null || !(margen >= 0) || margen > 500) throw new ErrorFormulario('El margen debe estar entre 0 y 500 %.');
      if (!(precio >= 0) || precio === null) throw new ErrorFormulario('Ingrese el precio de venta.');
      if (!(minimo >= 0)) throw new ErrorFormulario('El stock mínimo no es válido.');
      if (d.tipoMedida && !(rend > 0)) throw new ErrorFormulario('Indique el rendimiento: cuántas unidades se usan por m² o ml.');
      if (stockIni > 0 && !(costoIni > 0)) throw new ErrorFormulario('Indique el costo unitario del inventario inicial.');
      const cuerpo = {
        codigo: d.codigo.trim().toUpperCase(),
        nombre: d.nombre,
        marca: d.marca,
        idCategoria: Number(d.idCategoria),
        idUnidad: Number(d.idUnidad),
        monedaReferencia: d.monedaReferencia,
        afectadoTc: d.afectadoTc === 'on',
        stockMinimo: minimo,
        margenUtilidad: margen,
        precioVenta: precio,
        tipoMedida: d.tipoMedida || null,
        rendimiento: d.tipoMedida ? rend : null,
        activo: nuevo ? true : d.activo === 'on',
      };
      if (nuevo) {
        await api.post('/productos', { ...cuerpo, stockInicial: stockIni || null, costoInicial: stockIni > 0 ? costoIni : null });
        notificar(`Producto ${cuerpo.codigo} registrado`);
      } else {
        await api.put(`/productos/${p.id}`, cuerpo);
        notificar(`Producto ${cuerpo.codigo} actualizado`);
      }
      cargar(area);
    },
  });

  // Unidad visible en los campos de cantidad y precio sugerido con el margen.
  const uniSel = form.querySelector('[name="idUnidad"]');
  const medidaSel = form.querySelector('[name="tipoMedida"]');
  const sugerir = form.querySelector('#pr-sugerir');
  const abrev = () => unis.find((u) => String(u.id) === uniSel.value)?.abreviatura || '';
  const costoBase = () => (nuevo ? numero(form.querySelector('[name="costoInicial"]').value) || 0 : Math.max(Number(p.costoPromedio), Number(p.costoReposicion)));
  const sync = () => {
    form.querySelectorAll('[data-uni]').forEach((s) => (s.textContent = abrev()));
    const m = medidaSel.value;
    const rend = form.querySelector('[name="rendimiento"]');
    rend.disabled = !m;
    form.querySelector('#pr-rend-suf').textContent = m ? `${abrev() || 'u'}/${m === 'M2' ? 'm²' : 'ml'}` : '';
    form.querySelector('#pr-rend-nota').textContent = m
      ? `Unidades de venta que se usan por cada ${m === 'M2' ? 'metro cuadrado' : 'metro lineal'} (ej. 1,5 bolsas por m²).`
      : 'Se cotiza por unidad de venta.';
    const s = sugerido(costoBase(), 0, numero(form.querySelector('[name="margenUtilidad"]').value));
    sugerir.hidden = !(s > 0);
    sugerir.textContent = `Usar precio sugerido ${bs(s)}`;
    sugerir.dataset.valor = s;
  };
  uniSel.addEventListener('change', sync);
  medidaSel.addEventListener('change', sync);
  form.querySelector('[name="margenUtilidad"]').addEventListener('input', sync);
  form.querySelector('[name="costoInicial"]')?.addEventListener('input', sync);
  sugerir.addEventListener('click', () => {
    form.querySelector('[name="precioVenta"]').value = coma(sugerir.dataset.valor);
  });
  sync();
}
