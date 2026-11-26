// Enrutador por hash para la aplicación de página única.
import { sesion } from './api/http.js';
import { vistaLogin } from './views/login.js';
import { vistaPanel } from './views/panel.js';
import { vistaPendiente } from './views/pendiente.js';

// Módulos del sistema (Tabla 14). Se implementan en los sprints siguientes.
export const MODULOS = [
  { ruta: '/panel', titulo: 'Panel principal', vista: vistaPanel },
  { ruta: '/productos', titulo: 'Productos' },
  { ruta: '/tipo-cambio', titulo: 'Tipo de cambio' },
  { ruta: '/compras', titulo: 'Compras' },
  { ruta: '/cotizador', titulo: 'Cotizador' },
  { ruta: '/ventas', titulo: 'Punto de venta' },
  { ruta: '/cuentas-cobrar', titulo: 'Cuentas por cobrar' },
  { ruta: '/kardex', titulo: 'Kardex' },
  { ruta: '/precios', titulo: 'Costos y precios' },
  { ruta: '/proyecciones', titulo: 'Proyecciones' },
  { ruta: '/reportes', titulo: 'Reportes' },
];

function layout(contenedor, actual) {
  contenedor.innerHTML = `
    <div class="layout">
      <aside class="menu">
        <h1 class="marca">Triguero</h1>
        <nav>
          ${MODULOS.map(
            (m) => `<a href="#${m.ruta}" class="${m.ruta === actual ? 'activo' : ''}">${m.titulo}</a>`,
          ).join('')}
        </nav>
        <button id="btn-salir" class="secundario">Cerrar sesión</button>
      </aside>
      <main id="contenido" class="contenido"></main>
    </div>`;
  contenedor.querySelector('#btn-salir').addEventListener('click', () => {
    sesion.cerrar();
    window.location.hash = '#/login';
  });
  return contenedor.querySelector('#contenido');
}

function resolver(contenedor) {
  const ruta = window.location.hash.replace(/^#/, '') || '/panel';

  if (ruta === '/login') {
    vistaLogin(contenedor);
    return;
  }
  if (!sesion.token && import.meta.env.PROD) {
    window.location.hash = '#/login';
    return;
  }
  const modulo = MODULOS.find((m) => m.ruta === ruta) || MODULOS[0];
  const area = layout(contenedor, modulo.ruta);
  (modulo.vista || vistaPendiente)(area, modulo);
}

export function iniciarRouter(contenedor) {
  window.addEventListener('hashchange', () => resolver(contenedor));
  resolver(contenedor);
}
