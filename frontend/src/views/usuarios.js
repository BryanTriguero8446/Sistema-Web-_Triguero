// Usuarios y roles (solo administrador). Los usuarios no se eliminan: se desactivan.
import { api, sesion } from '../api/http.js';
import { notificar } from '../ui/notificacion.js';
import { icono } from '../ui/iconos.js';
import { escapar } from '../ui/formato.js';
import { ROL_TEXTO } from '../router.js';

const ROLES = ['ADMINISTRADOR', 'ASESOR', 'VENDEDOR', 'ALMACEN'];
const DESCRIPCION = {
  ADMINISTRADOR: 'Acceso total: configuración, precios, usuarios y reportes gerenciales.',
  ASESOR: 'Monitoreo, cartera, pagos, cobros y adelantos, y validación final de pedidos.',
  VENDEDOR: 'Solo cotizaciones y solicitudes de pedido. Sin historial de ventas ni cobros.',
  ALMACEN: 'Recepción de compras, despachos, ajustes de inventario y Kardex.',
};
const fechaHora = (iso) =>
  iso
    ? new Intl.DateTimeFormat('es-BO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
        .format(new Date(iso))
        .replace('.', '')
    : 'Nunca';

export function vistaUsuarios(area) {
  area.innerHTML = `
    <section class="modulo">
      <header class="modulo__cab aparece">
        <div>
          <h1 class="modulo__titulo">Usuarios y roles</h1>
          <p class="modulo__sub">Cree cuentas, asigne roles y desactive el acceso. Cada cambio queda en la bitácora.</p>
        </div>
        <div class="modulo__acciones">
          <button type="button" class="boton" id="u-nuevo">${icono('mas', 'ico ico--sm')} Nuevo usuario</button>
        </div>
      </header>
      <div class="roles-guia aparece" style="--i:1">
        ${ROLES.map((r) => `<div class="rol-tarjeta"><span class="etiqueta etiqueta--rol-${r.toLowerCase()}">${ROL_TEXTO[r]}</span><p>${DESCRIPCION[r]}</p></div>`).join('')}
      </div>
      <section class="tarjeta aparece" style="--i:2"><div id="u-tabla"></div></section>
      <div id="u-capa"></div>
    </section>`;
  area.querySelector('#u-nuevo').addEventListener('click', () => formulario(area, null));
  cargar(area);
}

async function cargar(area) {
  const cont = area.querySelector('#u-tabla');
  let lista;
  try {
    lista = await api.get('/usuarios');
  } catch (e) {
    cont.innerHTML = `<div class="vacio"><p>${escapar(e.message)}</p></div>`;
    return;
  }
  const yo = sesion.usuario?.id;
  cont.innerHTML = `
    <div class="tabla-env">
      <table class="tabla">
        <thead><tr><th scope="col">Nombre</th><th scope="col">Usuario</th><th scope="col">Rol</th><th scope="col">Último acceso</th><th scope="col">Estado</th><th scope="col"><span class="sr">Acciones</span></th></tr></thead>
        <tbody>
          ${lista
            .map(
              (u) => `
            <tr class="${u.activo ? '' : 'fila-inactiva'}">
              <th scope="row">${escapar(u.nombre)}${u.id === yo ? ' <small class="suave">(usted)</small>' : ''}${u.telefono ? `<small class="suave bloque">${escapar(u.telefono)}</small>` : ''}</th>
              <td class="mono">${escapar(u.username)}</td>
              <td><span class="etiqueta etiqueta--rol-${u.rol.toLowerCase()}">${ROL_TEXTO[u.rol] || u.rol}</span></td>
              <td class="suave">${fechaHora(u.ultimoAcceso)}</td>
              <td><span class="estado ${u.activo ? 'estado--aceptada' : 'estado--vencida'}">${u.activo ? 'Activo' : 'Inactivo'}</span></td>
              <td class="acciones"><button type="button" class="boton boton--sec boton--sm" data-editar="${u.id}">${icono('editar', 'ico ico--xs')} Editar</button></td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
  cont.querySelectorAll('[data-editar]').forEach((b) =>
    b.addEventListener('click', () => formulario(area, lista.find((u) => String(u.id) === b.dataset.editar))),
  );
}

function formulario(area, u) {
  const capa = area.querySelector('#u-capa');
  const nuevo = !u;
  const yo = !nuevo && u.id === sesion.usuario?.id;
  capa.innerHTML = `
    <div class="cortina" data-cerrar></div>
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="u-titulo">
      <header class="modal__cab">
        <h2 id="u-titulo">${nuevo ? 'Nuevo usuario' : `Editar · ${escapar(u.username)}`}</h2>
        <button type="button" class="icono-boton" data-cerrar aria-label="Cerrar">×</button>
      </header>
      <form class="modal__cuerpo" id="u-form" novalidate>
        <label>Nombre completo *<input name="nombre" maxlength="100" required value="${escapar(u?.nombre || '')}" /></label>
        <div class="rejilla-transporte">
          <label>Usuario *<input name="username" maxlength="40" ${nuevo ? '' : 'readonly'} value="${escapar(u?.username || '')}" autocomplete="off" /></label>
          <label>Teléfono<input name="telefono" maxlength="20" value="${escapar(u?.telefono || '')}" /></label>
        </div>
        <label>Rol *
          <select name="rol" ${yo ? 'disabled title="No puede cambiar su propio rol"' : ''}>
            ${ROLES.map((r) => `<option value="${r}" ${u?.rol === r ? 'selected' : ''}>${ROL_TEXTO[r]}</option>`).join('')}
          </select>
          <small class="suave" id="u-desc">${DESCRIPCION[u?.rol || 'ADMINISTRADOR']}</small>
        </label>
        <label>${nuevo ? 'Contraseña temporal *' : 'Nueva contraseña (opcional)'}
          <input name="clave" type="password" autocomplete="new-password" placeholder="Mínimo 8 caracteres, con letras y números" />
        </label>
        ${
          nuevo || yo
            ? ''
            : `<label class="casilla"><input type="checkbox" name="activo" ${u.activo ? 'checked' : ''} /> Usuario activo (puede iniciar sesión)</label>`
        }
        <p class="error" id="u-error" role="alert" hidden></p>
        <footer class="modal__pie">
          <button type="button" class="boton boton--sec" data-cerrar>Cancelar</button>
          <button type="submit" class="boton">${nuevo ? 'Crear usuario' : 'Guardar cambios'}</button>
        </footer>
      </form>
    </div>`;
  const form = capa.querySelector('#u-form');
  const err = capa.querySelector('#u-error');
  const cerrar = () => (capa.innerHTML = '');
  capa.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrar));
  form.querySelector('[name="rol"]').addEventListener('change', (e) => {
    capa.querySelector('#u-desc').textContent = DESCRIPCION[e.target.value];
  });
  form.querySelector('[name="nombre"]').focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    const d = Object.fromEntries(new FormData(form));
    const fallo = (m) => {
      err.textContent = m;
      err.hidden = false;
    };
    if (!d.nombre?.trim()) return fallo('Ingrese el nombre.');
    if (nuevo && !/^[a-z0-9._]{3,40}$/.test((d.username || '').trim().toLowerCase())) return fallo('Usuario: 3 a 40 caracteres (letras minúsculas, números, punto o guion bajo).');
    if ((nuevo || d.clave) && !(d.clave?.length >= 8 && /\d/.test(d.clave) && /[A-Za-z]/.test(d.clave))) return fallo('La contraseña debe tener al menos 8 caracteres, con letras y números.');
    try {
      if (nuevo) {
        await api.post('/usuarios', { nombre: d.nombre, username: d.username, rol: d.rol, telefono: d.telefono, clave: d.clave });
        notificar(`Usuario ${d.username} creado`);
      } else {
        await api.patch(`/usuarios/${u.id}`, {
          nombre: d.nombre,
          telefono: d.telefono,
          rol: yo ? u.rol : d.rol,
          activo: yo ? true : d.activo === 'on',
        });
        if (d.clave) await api.post(`/usuarios/${u.id}/clave`, { clave: d.clave });
        notificar(`Usuario ${u.username} actualizado`);
      }
      cerrar();
      cargar(area);
    } catch (ex) {
      fallo(ex.detalle?.campos ? Object.values(ex.detalle.campos).join('. ') : ex.message);
    }
  });
}
