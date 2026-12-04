// Clientes y proveedores: listado, alta y edición.
//  - Clientes: crédito (RN-10: solo clientes fijos, hasta 3 días) y límite de crédito.
//    Un cliente eventual pasa a fijo (frecuente) al superar 4 compras validadas.
//  - Proveedores: consulta para el asesor; alta y edición solo el administrador.
import { api } from '../api/http.js';
import { notificar } from '../ui/notificacion.js';
import { icono } from '../ui/iconos.js';
import { bs, cantidad, fechaCorta, escapar } from '../ui/formato.js';
import { abrirModal, ErrorFormulario, numero } from '../ui/modal.js';

const COMPRAS_FRECUENTE = 4;
const TAM = 15;
const estado = { pestana: 'clientes', q: '', tipo: '', inactivos: false, pagina: 0 };
let esAdmin = false;

export function vistaClientes(area, _modulo, usuario) {
  esAdmin = usuario?.rol === 'ADMINISTRADOR';
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Clientes y proveedores</h1>
          <p class="modulo__sub">Datos de contacto, condiciones de crédito y compras de cada cliente.</p>
        </div>
        <div class="modulo__acciones"><button type="button" class="boton" id="cl-nuevo"></button></div>
      </header>
      <div class="pestanas aparece" role="tablist" aria-label="Terceros">
        <button type="button" role="tab" class="pestana" data-pestana="clientes">Clientes</button>
        <button type="button" role="tab" class="pestana" data-pestana="proveedores">Proveedores</button>
      </div>
      <section class="tarjeta aparece" style="--i:1">
        <div class="filtros">
          <input type="search" class="filtros__buscar" id="cl-q" aria-label="Buscar" />
          <div class="chips" role="group" aria-label="Tipo de cliente" id="cl-tipos">
            ${[['', 'Todos'], ['FIJO', 'Fijos'], ['EVENTUAL', 'Eventuales']]
              .map(([v, t]) => `<button type="button" class="chip" data-tipo="${v}">${t}</button>`)
              .join('')}
          </div>
          <label class="casilla"><input type="checkbox" id="cl-inactivos" /> Ver inactivos</label>
        </div>
        <div id="cl-tabla"></div>
      </section>
      <div id="cl-capa"></div>
    </section>`;

  let t;
  area.querySelector('#cl-q').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => {
      estado.q = e.target.value;
      estado.pagina = 0;
      cargar(area);
    }, 250);
  });
  area.querySelectorAll('[data-tipo]').forEach((b) =>
    b.addEventListener('click', () => {
      estado.tipo = b.dataset.tipo;
      estado.pagina = 0;
      cargar(area);
    }),
  );
  area.querySelector('#cl-inactivos').addEventListener('change', (e) => {
    estado.inactivos = e.target.checked;
    estado.pagina = 0;
    cargar(area);
  });
  area.querySelectorAll('[data-pestana]').forEach((b) =>
    b.addEventListener('click', () => {
      estado.pestana = b.dataset.pestana;
      estado.q = '';
      estado.pagina = 0;
      area.querySelector('#cl-q').value = '';
      cargar(area);
    }),
  );
  area.querySelector('#cl-nuevo').addEventListener('click', () =>
    estado.pestana === 'clientes' ? formCliente(area, null) : formProveedor(area, null),
  );
  cargar(area);
}

function cabecera(area) {
  const clientes = estado.pestana === 'clientes';
  area.querySelectorAll('[data-pestana]').forEach((b) => {
    const sel = b.dataset.pestana === estado.pestana;
    b.classList.toggle('es-activo', sel);
    b.setAttribute('aria-selected', String(sel));
  });
  area.querySelectorAll('[data-tipo]').forEach((b) => {
    b.classList.toggle('es-activo', b.dataset.tipo === estado.tipo);
    b.setAttribute('aria-pressed', String(b.dataset.tipo === estado.tipo));
  });
  area.querySelector('#cl-tipos').hidden = !clientes;
  area.querySelector('#cl-q').placeholder = clientes ? 'Buscar por nombre, CI/NIT o teléfono…' : 'Buscar por razón social o NIT…';
  const nuevo = area.querySelector('#cl-nuevo');
  nuevo.hidden = !clientes && !esAdmin;
  nuevo.innerHTML = `${icono('mas', 'ico ico--sm')} ${clientes ? 'Nuevo cliente' : 'Nuevo proveedor'}`;
}

function cargar(area) {
  cabecera(area);
  const cont = area.querySelector('#cl-tabla');
  cont.innerHTML = '<div class="es-cargando" style="padding:1rem 0"><span class="hueso"></span><span class="hueso"></span></div>';
  return estado.pestana === 'clientes' ? cargarClientes(area, cont) : cargarProveedores(area, cont);
}

/* =============================== clientes =============================== */

async function cargarClientes(area, cont) {
  const qs = new URLSearchParams({ pagina: estado.pagina, tamanio: TAM, inactivos: estado.inactivos });
  if (estado.q.trim()) qs.set('q', estado.q.trim());
  if (estado.tipo) qs.set('tipo', estado.tipo);
  let r;
  try {
    r = await api.get(`/clientes/gestion?${qs}`);
  } catch (e) {
    cont.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  if (!r.contenido.length) {
    cont.innerHTML = `<div class="vacio"><p>${estado.q || estado.tipo ? 'No hay clientes con esos filtros.' : 'Todavía no hay clientes registrados.'}</p></div>`;
    return;
  }
  const paginas = Math.ceil(r.total / TAM);
  cont.innerHTML = `
    <div class="tabla-env">
      <table class="tabla">
        <thead><tr>
          <th scope="col">Cliente</th><th scope="col">CI / NIT</th><th scope="col">Tipo</th>
          <th scope="col" class="num">Compras</th><th scope="col">Crédito</th><th scope="col" class="num">Saldo pendiente</th>
          <th scope="col"><span class="sr">Acciones</span></th>
        </tr></thead>
        <tbody>
          ${r.contenido
            .map(
              (c) => `
            <tr class="${c.activo ? '' : 'fila-inactiva'}">
              <th scope="row">
                ${escapar(c.nombre)}
                ${c.compras > COMPRAS_FRECUENTE ? `<span class="etiqueta etiqueta--frecuente" title="Más de ${COMPRAS_FRECUENTE} compras validadas">★ Frecuente</span>` : ''}
                <small class="suave bloque">${[c.telefono, c.destinoHabitual].filter(Boolean).map(escapar).join(' · ') || '—'}</small>
              </th>
              <td class="mono">${escapar(c.ciNit || '—')}</td>
              <td><span class="etiqueta ${c.tipoCliente === 'FIJO' ? 'etiqueta--fijo' : ''}">${c.tipoCliente === 'FIJO' ? 'Fijo' : 'Eventual'}</span></td>
              <td class="num">${cantidad(c.compras)}${c.ultimaCompra ? `<small class="suave bloque">últ. ${fechaCorta(c.ultimaCompra)}</small>` : ''}</td>
              <td>${c.creditoHabilitado ? `${bs(c.limiteCredito)}<small class="suave bloque">${c.diasCredito} ${c.diasCredito === 1 ? 'día' : 'días'}</small>` : '<span class="suave">Al contado</span>'}</td>
              <td class="num ${Number(c.saldoPendiente) > 0 ? 'texto-peligro' : 'suave'}">${bs(c.saldoPendiente)}</td>
              <td class="acciones"><button type="button" class="boton boton--sec boton--sm" data-editar="${c.id}">${icono('editar', 'ico ico--xs')} Editar</button></td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>
    ${paginacion(r.total, paginas)}`;
  cont.querySelectorAll('[data-editar]').forEach((b) =>
    b.addEventListener('click', () => formCliente(area, r.contenido.find((c) => String(c.id) === b.dataset.editar))),
  );
  enlazarPaginacion(area, cont, paginas);
}

function formCliente(area, c) {
  const nuevo = !c;
  const { form } = abrirModal(area.querySelector('#cl-capa'), {
    titulo: nuevo ? 'Nuevo cliente' : `Editar · ${c.nombre}`,
    boton: nuevo ? 'Registrar cliente' : 'Guardar cambios',
    ancha: true,
    cuerpo: `
      <div class="rejilla-transporte">
        <label class="rejilla-pago__ancho">Nombre o razón social *<input name="nombre" maxlength="150" required value="${escapar(c?.nombre || '')}" /></label>
        <label>CI / NIT<input name="ciNit" maxlength="20" value="${escapar(c?.ciNit || '')}" /></label>
        <label>Teléfono<input name="telefono" maxlength="20" inputmode="tel" value="${escapar(c?.telefono || '')}" /></label>
        <label>Dirección<input name="direccion" maxlength="200" value="${escapar(c?.direccion || '')}" /></label>
        <label>Destino habitual de entrega<input name="destinoHabitual" maxlength="100" placeholder="Ej. Viacha, Caranavi" value="${escapar(c?.destinoHabitual || '')}" /></label>
      </div>
      <fieldset class="grupo-campos">
        <legend>Tipo y crédito</legend>
        <div class="rejilla-transporte">
          <label>Tipo de cliente *
            <select name="tipoCliente">
              <option value="EVENTUAL" ${c?.tipoCliente !== 'FIJO' ? 'selected' : ''}>Eventual</option>
              <option value="FIJO" ${c?.tipoCliente === 'FIJO' ? 'selected' : ''}>Fijo</option>
            </select>
          </label>
          <label class="casilla casilla--alineada"><input type="checkbox" name="creditoHabilitado" ${c?.creditoHabilitado ? 'checked' : ''} /> Habilitar venta al crédito</label>
          <label>Límite de crédito (Bs)<span class="campo-num"><input name="limiteCredito" inputmode="decimal" value="${c?.limiteCredito ? String(c.limiteCredito).replace('.', ',') : ''}" /><span class="campo-num__sufijo">Bs</span></span></label>
          <label>Plazo (días)
            <select name="diasCredito">${[0, 1, 2, 3].map((d) => `<option value="${d}" ${(c?.diasCredito ?? 3) === d ? 'selected' : ''}>${d} ${d === 1 ? 'día' : 'días'}</option>`).join('')}</select>
          </label>
        </div>
        <p class="nota-campo" id="cl-nota"></p>
      </fieldset>
      ${nuevo ? '' : `<label class="casilla"><input type="checkbox" name="activo" ${c.activo ? 'checked' : ''} /> Cliente activo</label>`}
      ${nuevo ? '' : `<p class="nota-campo">${cantidad(c.compras)} compras validadas · saldo pendiente ${bs(c.saldoPendiente)}</p>`}`,
    enviar: async (d) => {
      const credito = d.creditoHabilitado === 'on';
      const limite = numero(d.limiteCredito);
      if (!d.nombre.trim()) throw new ErrorFormulario('Ingrese el nombre del cliente.');
      if (credito && d.tipoCliente !== 'FIJO') throw new ErrorFormulario('Solo los clientes fijos pueden comprar al crédito.');
      if (Number.isNaN(limite) || (limite ?? 0) < 0) throw new ErrorFormulario('El límite de crédito no es válido.');
      if (credito && !(limite > 0)) throw new ErrorFormulario('Indique el límite de crédito.');
      const cuerpo = {
        tipoCliente: d.tipoCliente,
        nombre: d.nombre,
        ciNit: d.ciNit,
        telefono: d.telefono,
        direccion: d.direccion,
        destinoHabitual: d.destinoHabitual,
        creditoHabilitado: credito,
        // Los campos deshabilitados no viajan en el formulario: sin crédito se conserva el plazo por defecto.
        diasCredito: credito ? Number(d.diasCredito) : (c?.diasCredito ?? 3),
        limiteCredito: credito ? limite : 0,
        activo: nuevo ? true : d.activo === 'on',
      };
      if (nuevo) await api.post('/clientes/registro', cuerpo);
      else await api.put(`/clientes/${c.id}`, cuerpo);
      notificar(nuevo ? `Cliente ${d.nombre.trim()} registrado` : 'Cliente actualizado');
      cargar(area);
    },
  });
  // El crédito solo se habilita para clientes fijos (RN-10).
  const tipo = form.querySelector('[name="tipoCliente"]');
  const cred = form.querySelector('[name="creditoHabilitado"]');
  const sync = () => {
    const fijo = tipo.value === 'FIJO';
    cred.disabled = !fijo;
    if (!fijo) cred.checked = false;
    form.querySelector('[name="limiteCredito"]').disabled = !cred.checked;
    form.querySelector('[name="diasCredito"]').disabled = !cred.checked;
    form.querySelector('#cl-nota').textContent = fijo
      ? 'Plazo máximo de 3 días (RN-10).'
      : `El crédito es solo para clientes fijos. Un cliente eventual pasa a fijo automáticamente al superar ${COMPRAS_FRECUENTE} compras.`;
  };
  tipo.addEventListener('change', sync);
  cred.addEventListener('change', sync);
  sync();
}

/* =============================== proveedores =============================== */

const TIPO_PROV = { FABRICA: 'Fábrica', IMPORTADORA: 'Importadora' };

async function cargarProveedores(area, cont) {
  const qs = new URLSearchParams({ inactivos: estado.inactivos });
  if (estado.q.trim()) qs.set('q', estado.q.trim());
  let lista;
  try {
    lista = await api.get(`/proveedores?${qs}`);
  } catch (e) {
    cont.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  if (!lista.length) {
    cont.innerHTML = `<div class="vacio"><p>${estado.q ? 'No hay proveedores con esa búsqueda.' : 'Todavía no hay proveedores registrados.'}</p></div>`;
    return;
  }
  cont.innerHTML = `
    <div class="tabla-env">
      <table class="tabla">
        <thead><tr>
          <th scope="col">Razón social</th><th scope="col">NIT</th><th scope="col">Tipo</th>
          <th scope="col">Contacto</th><th scope="col">Moneda</th>
          ${esAdmin ? '<th scope="col"><span class="sr">Acciones</span></th>' : ''}
        </tr></thead>
        <tbody>
          ${lista
            .map(
              (p) => `
            <tr class="${p.activo ? '' : 'fila-inactiva'}">
              <th scope="row">${escapar(p.razonSocial)}${p.direccion ? `<small class="suave bloque">${escapar(p.direccion)}</small>` : ''}</th>
              <td class="mono">${escapar(p.nit)}</td>
              <td><span class="etiqueta">${TIPO_PROV[p.tipo] || p.tipo}</span></td>
              <td>${escapar(p.contacto || '—')}${p.telefono ? `<small class="suave bloque">${escapar(p.telefono)}</small>` : ''}</td>
              <td class="mono">${p.monedaHabitual}</td>
              ${esAdmin ? `<td class="acciones"><button type="button" class="boton boton--sec boton--sm" data-editar="${p.id}">${icono('editar', 'ico ico--xs')} Editar</button></td>` : ''}
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
  cont.querySelectorAll('[data-editar]').forEach((b) =>
    b.addEventListener('click', () => formProveedor(area, lista.find((p) => String(p.id) === b.dataset.editar))),
  );
}

function formProveedor(area, p) {
  const nuevo = !p;
  abrirModal(area.querySelector('#cl-capa'), {
    titulo: nuevo ? 'Nuevo proveedor' : `Editar · ${p.razonSocial}`,
    boton: nuevo ? 'Registrar proveedor' : 'Guardar cambios',
    ancha: true,
    cuerpo: `
      <div class="rejilla-transporte">
        <label class="rejilla-pago__ancho">Razón social *<input name="razonSocial" maxlength="150" required value="${escapar(p?.razonSocial || '')}" /></label>
        <label>NIT *<input name="nit" maxlength="20" required value="${escapar(p?.nit || '')}" /></label>
        <label>Tipo *
          <select name="tipo">${Object.entries(TIPO_PROV).map(([v, t]) => `<option value="${v}" ${p?.tipo === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
        </label>
        <label>Persona de contacto<input name="contacto" maxlength="100" value="${escapar(p?.contacto || '')}" /></label>
        <label>Teléfono<input name="telefono" maxlength="20" inputmode="tel" value="${escapar(p?.telefono || '')}" /></label>
        <label>Dirección<input name="direccion" maxlength="200" value="${escapar(p?.direccion || '')}" /></label>
        <label>Moneda habitual
          <select name="monedaHabitual">
            <option value="BOB" ${p?.monedaHabitual !== 'USD' ? 'selected' : ''}>Bolivianos (BOB)</option>
            <option value="USD" ${p?.monedaHabitual === 'USD' ? 'selected' : ''}>Dólares (USD)</option>
          </select>
        </label>
      </div>
      ${nuevo ? '' : `<label class="casilla"><input type="checkbox" name="activo" ${p.activo ? 'checked' : ''} /> Proveedor activo</label>`}`,
    enviar: async (d) => {
      if (!d.razonSocial.trim()) throw new ErrorFormulario('Ingrese la razón social.');
      if (!d.nit.trim()) throw new ErrorFormulario('Ingrese el NIT.');
      const cuerpo = { ...d, activo: nuevo ? true : d.activo === 'on' };
      if (nuevo) await api.post('/proveedores', cuerpo);
      else await api.put(`/proveedores/${p.id}`, cuerpo);
      notificar(nuevo ? `Proveedor ${d.razonSocial.trim()} registrado` : 'Proveedor actualizado');
      cargar(area);
    },
  });
}

/* =============================== paginación =============================== */

function paginacion(total, paginas) {
  if (paginas <= 1) return `<p class="paginacion suave">${total} ${total === 1 ? 'registro' : 'registros'}</p>`;
  return `
    <div class="paginacion">
      <span class="suave">${total} registros</span>
      <div class="paginacion__botones">
        <button type="button" class="boton boton--sec boton--sm" data-pag="-1" ${estado.pagina === 0 ? 'disabled' : ''}>Anterior</button>
        <span>Página ${estado.pagina + 1} de ${paginas}</span>
        <button type="button" class="boton boton--sec boton--sm" data-pag="1" ${estado.pagina >= paginas - 1 ? 'disabled' : ''}>Siguiente</button>
      </div>
    </div>`;
}

function enlazarPaginacion(area, cont, paginas) {
  cont.querySelectorAll('[data-pag]').forEach((b) =>
    b.addEventListener('click', () => {
      estado.pagina = Math.min(paginas - 1, Math.max(0, estado.pagina + Number(b.dataset.pag)));
      cargar(area);
    }),
  );
}
