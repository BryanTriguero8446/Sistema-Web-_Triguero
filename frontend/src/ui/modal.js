// Formulario en ventana modal: cierre con Esc, cortina o "Cancelar",
// foco en el primer campo y mensaje de error accesible.
import { escapar } from './formato.js';

/**
 * @param capa      contenedor donde se pinta la modal
 * @param titulo    texto del encabezado
 * @param cuerpo    HTML de los campos
 * @param enviar    async (datos, form) => void; si lanza, se muestra el error
 * @param boton     texto del botón principal
 * @param ancha     modal más ancha (formularios de dos columnas)
 */
export function abrirModal(capa, { titulo, cuerpo, enviar, boton = 'Guardar', ancha = false, alAbrir }) {
  capa.innerHTML = `
    <div class="cortina" data-cerrar></div>
    <div class="modal ${ancha ? 'modal--ancha' : ''}" role="dialog" aria-modal="true" aria-labelledby="m-titulo">
      <header class="modal__cab">
        <h2 id="m-titulo">${escapar(titulo)}</h2>
        <button type="button" class="icono-boton" data-cerrar aria-label="Cerrar">×</button>
      </header>
      <form class="modal__cuerpo" novalidate>
        ${cuerpo}
        <p class="error" role="alert" hidden></p>
        <footer class="modal__pie">
          <button type="button" class="boton boton--sec" data-cerrar>Cancelar</button>
          <button type="submit" class="boton">${escapar(boton)}</button>
        </footer>
      </form>
    </div>`;
  const form = capa.querySelector('form');
  const err = capa.querySelector('.error');
  const enviarBtn = form.querySelector('[type="submit"]');
  const alTeclado = (e) => e.key === 'Escape' && cerrar();
  const cerrar = () => {
    document.removeEventListener('keydown', alTeclado);
    capa.innerHTML = '';
  };
  const fallo = (m) => {
    err.textContent = m;
    err.hidden = false;
  };
  document.addEventListener('keydown', alTeclado);
  capa.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrar));
  form.querySelector('input:not([type="hidden"]):not([readonly]), select, textarea')?.focus();
  alAbrir?.(form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    enviarBtn.disabled = true;
    try {
      await enviar(Object.fromEntries(new FormData(form)), form);
      cerrar();
    } catch (ex) {
      fallo(ex.detalle?.campos ? Object.values(ex.detalle.campos).join('. ') : ex.message);
    } finally {
      enviarBtn.disabled = false;
    }
  });
  return { form, cerrar, fallo };
}

/** Error de validación en el formulario: se muestra sin llamar al servidor. */
export class ErrorFormulario extends Error {}

/** Lee un número escrito con coma o punto decimal ("12,07" o "12.07"). */
export const numero = (v) => {
  const t = String(v ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

/** Fecha local de hoy en formato ISO (yyyy-mm-dd). */
export const hoyIso = (dias = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
