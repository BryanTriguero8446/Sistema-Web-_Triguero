// Piezas compartidas por ventas, compras, cuentas y reportes:
// tarjetas KPI, paginación, cajón lateral y apertura de PDF protegidos.
import { api, descargar } from '../api/http.js';
import { notificar } from './notificacion.js';
import { escapar } from './formato.js';

export const kpi = (etq, valor, nota = '', clase = '') => `
  <article class="tarjeta kpi ${clase}">
    <p class="kpi__etq">${etq}</p>
    <p class="kpi__valor">${valor}</p>
    ${nota ? `<p class="kpi__nota suave">${nota}</p>` : ''}
  </article>`;

export const fechaHora = (iso) =>
  iso
    ? new Intl.DateTimeFormat('es-BO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
        .format(new Date(iso))
        .replace('.', '')
    : '';

/** Paginación: llama a ir(nuevaPagina) al cambiar de página. */
export function paginacion(cont, { total, pagina, tamanio }, ir) {
  const paginas = Math.max(1, Math.ceil(total / tamanio));
  const zona = document.createElement('div');
  zona.innerHTML =
    paginas <= 1
      ? `<p class="paginacion suave">${total} ${total === 1 ? 'registro' : 'registros'}</p>`
      : `<div class="paginacion">
          <span class="suave">${total} registros</span>
          <div class="paginacion__botones">
            <button type="button" class="boton boton--sec boton--sm" data-pag="-1" ${pagina === 0 ? 'disabled' : ''}>Anterior</button>
            <span>Página ${pagina + 1} de ${paginas}</span>
            <button type="button" class="boton boton--sec boton--sm" data-pag="1" ${pagina >= paginas - 1 ? 'disabled' : ''}>Siguiente</button>
          </div>
        </div>`;
  zona.querySelectorAll('[data-pag]').forEach((b) => b.addEventListener('click', () => ir(pagina + Number(b.dataset.pag))));
  cont.append(zona);
}

/** Cajón lateral de detalle. Devuelve { zona, cerrar }. */
export function abrirCajon(capa, { antetitulo = '', titulo, sub = '', cuerpo, pie = '' }) {
  capa.innerHTML = `
    <div class="cortina" data-cerrar></div>
    <aside class="cajon" role="dialog" aria-modal="true" aria-labelledby="cj-titulo">
      <header class="cajon__cab">
        <div>
          ${antetitulo ? `<p class="suave mono">${antetitulo}</p>` : ''}
          <h2 id="cj-titulo">${escapar(titulo)}</h2>
          ${sub ? `<p class="suave">${sub}</p>` : ''}
        </div>
        <button type="button" class="icono-boton" data-cerrar aria-label="Cerrar">×</button>
      </header>
      <div class="cajon__cuerpo">${cuerpo}</div>
      <footer class="cajon__pie">${pie}<button type="button" class="boton" data-cerrar>Cerrar</button></footer>
    </aside>`;
  const esc = (e) => e.key === 'Escape' && cerrar();
  const cerrar = () => {
    capa.innerHTML = '';
    document.removeEventListener('keydown', esc);
  };
  document.addEventListener('keydown', esc);
  capa.querySelectorAll('[data-cerrar]').forEach((b) => b.addEventListener('click', cerrar));
  capa.querySelector('.cajon [data-cerrar]').focus();
  return { zona: capa, cerrar };
}

export const dato = (etq, valor) => (valor || valor === 0 ? `<div class="ficha__fila"><dt>${etq}</dt><dd>${valor}</dd></div>` : '');

/** Abre un PDF protegido en una pestaña nueva (abierta antes de la consulta para evitar el bloqueo). */
export async function abrirPdf(ruta, nombre, boton) {
  const pestana = window.open('', '_blank');
  if (boton) boton.disabled = true;
  try {
    const blob = await api.blob(ruta);
    const url = URL.createObjectURL(blob);
    if (pestana) pestana.location.href = url;
    else await descargar(ruta, nombre);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    pestana?.close();
    notificar(e.message, 'error');
  } finally {
    if (boton) boton.disabled = false;
  }
}

/** Descarga un CSV generado en el navegador (separador ; para Excel en español). */
/** Evita la inyeccion de formulas en Excel: un texto que empieza con = + - @ se antepone con '. */
export function textoSeguroCsv(v) {
  const t = v == null ? '' : String(v);
  return /^[=+\-@\t\r]/.test(t) && !/^-?\d+([.,]\d+)?$/.test(t) ? `'${t}` : t;
}

export function descargarCsv(nombre, columnas, filas) {
  const celda = (v) => {
    const t = textoSeguroCsv(v);
    return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const texto = [columnas, ...filas].map((f) => f.map(celda).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + texto], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
