// Selector de cliente con búsqueda y registro rápido (CU09, paso 1).
import { api } from '../api/http.js';
import { crearBuscador } from './buscador.js';
import { notificar } from './notificacion.js';
import { icono } from './iconos.js';
import { escapar } from './formato.js';

export function selectorCliente(zona, { actual, alCambiar, placeholder = 'Buscar cliente por nombre, CI/NIT o teléfono…' }) {
  const pintar = (cliente) => {
    if (cliente) {
      zona.innerHTML = `
        <div class="cliente-elegido">
          <span class="cliente-elegido__avatar" aria-hidden="true">${escapar(cliente.nombre.charAt(0).toUpperCase())}</span>
          <div class="cliente-elegido__datos">
            <strong>${escapar(cliente.nombre)}</strong>
            <small>${cliente.tipoCliente === 'FIJO' ? 'Cliente fijo' : 'Cliente eventual'}${cliente.ciNit ? ` · CI/NIT ${escapar(cliente.ciNit)}` : ''}${cliente.telefono ? ` · ${escapar(cliente.telefono)}` : ''}</small>
          </div>
          <button type="button" class="boton boton--sec boton--sm" data-cambiar>Cambiar</button>
        </div>`;
      zona.querySelector('[data-cambiar]').addEventListener('click', () => {
        alCambiar(null);
        pintar(null);
      });
      return;
    }
    zona.innerHTML = `
      <div data-buscar></div>
      <button type="button" class="enlace enlace--boton" data-nuevo>${icono('mas', 'ico ico--xs')} Registrar cliente nuevo</button>
      <form class="form-cliente" hidden novalidate>
        <div class="rejilla-form">
          <label>Nombre o razón social *<input name="nombre" maxlength="120" required /></label>
          <label>CI / NIT<input name="ciNit" maxlength="20" /></label>
          <label>Celular / WhatsApp<input name="telefono" maxlength="20" inputmode="tel" /></label>
        </div>
        <p class="error" role="alert" hidden></p>
        <div class="form-cliente__acciones">
          <button type="button" class="boton boton--sec boton--sm" data-cancelar>Cancelar</button>
          <button type="submit" class="boton boton--sm">Registrar y usar</button>
        </div>
      </form>`;
    const elegir = (c) => {
      alCambiar(c);
      pintar(c);
    };
    crearBuscador(zona.querySelector('[data-buscar]'), {
      placeholder,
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
    const form = zona.querySelector('form');
    const err = form.querySelector('.error');
    zona.querySelector('[data-nuevo]').addEventListener('click', () => {
      form.hidden = false;
      form.querySelector('[name="nombre"]').focus();
    });
    form.querySelector('[data-cancelar]').addEventListener('click', () => {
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
  };
  pintar(actual);
}
