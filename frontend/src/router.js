// Enrutador por hash y estructura común: menú lateral por rol,
// barra superior con el usuario y el tipo de cambio vigente.
import { api, sesion, reiniciarApp } from './api/http.js';
import { panelDemo } from './api/demo.js';
import { icono } from './ui/iconos.js';
import { tc, porcentaje, variacion, escapar } from './ui/formato.js';
import { vistaLogin } from './views/login.js';
import { vistaPanel } from './views/panel.js';
import { vistaPendiente } from './views/pendiente.js';
import { vistaCotizador } from './views/cotizador.js';
import { vistaViguetas } from './views/viguetas.js';
import { vistaPedidos } from './views/pedidos.js';
import { vistaUsuarios } from './views/usuarios.js';
import { vistaPrecios } from './views/precios.js';
import { vistaTipoCambio } from './views/tipoCambio.js';
import { vistaClientes } from './views/clientes.js';
import { vistaKardex } from './views/kardex.js';
import { vistaProductos } from './views/productos.js';
import { vistaDespachos } from './views/despachos.js';
import { vistaVentas } from './views/ventas.js';
import { vistaCompras } from './views/compras.js';
import { vistaCuentasCobrar } from './views/cuentasCobrar.js';
import { vistaReportes } from './views/reportes.js';
import { vistaProyecciones } from './views/proyecciones.js';

// Roles (RBAC):
//  ADMINISTRADOR  acceso total, precios, usuarios y reportes gerenciales.
//  ASESOR         monitoreo, cartera, pagos, cobros/adelantos y validación de pedidos.
//  VENDEDOR       solo cotizaciones y solicitudes de pedido (sin ventas ni cobros).
//  ALMACEN        compras, despachos y Kardex.
const A = 'ADMINISTRADOR';
const S = 'ASESOR';
const V = 'VENDEDOR';
const AL = 'ALMACEN';
const TODOS = [A, S, V, AL];

export const ROL_TEXTO = { ADMINISTRADOR: 'Administrador', ASESOR: 'Asesor comercial', VENDEDOR: 'Vendedor', ALMACEN: 'Almacén' };

export const GRUPOS = [
  {
    titulo: null,
    modulos: [{ ruta: '/panel', titulo: 'Panel principal', icono: 'panel', roles: TODOS, vista: vistaPanel }],
  },
  {
    titulo: 'Comercial',
    modulos: [
      { ruta: '/cotizador', titulo: 'Cotizador', icono: 'cotizador', roles: [A, S, V], vista: vistaCotizador },
      { ruta: '/pedidos', titulo: 'Pedidos y cobros', tituloPor: { VENDEDOR: 'Mis pedidos' }, icono: 'cobrar', roles: [A, S, V], vista: vistaPedidos },
      { ruta: '/ventas', titulo: 'Punto de venta', icono: 'ventas', roles: [A, S], vista: vistaVentas },
      { ruta: '/cuentas-cobrar', titulo: 'Cuentas por cobrar', icono: 'cobrar', roles: [A, S], vista: vistaCuentasCobrar },
      { ruta: '/clientes', titulo: 'Clientes y proveedores', icono: 'usuarios', roles: [A, S], vista: vistaClientes },
    ],
  },
  {
    titulo: 'Inventario',
    modulos: [
      { ruta: '/productos', titulo: 'Productos', icono: 'productos', roles: [A], vista: vistaProductos },
      { ruta: '/compras', titulo: 'Compras', icono: 'compras', roles: [A, AL], vista: vistaCompras },
      { ruta: '/despachos', titulo: 'Despachos', icono: 'pedido', roles: [A, S, AL], vista: vistaDespachos },
      { ruta: '/kardex', titulo: 'Kardex', icono: 'kardex', roles: [A, S, AL], vista: vistaKardex },
    ],
  },
  {
    titulo: 'Costos',
    modulos: [
      { ruta: '/tipo-cambio', titulo: 'Tipo de cambio', icono: 'cambio', roles: [A, S], vista: vistaTipoCambio },
      { ruta: '/precios', titulo: 'Costos y precios', icono: 'precios', roles: [A], vista: vistaPrecios },
    ],
  },
  {
    titulo: 'Análisis',
    modulos: [
      { ruta: '/proyecciones', titulo: 'Proyecciones', icono: 'proyecciones', roles: [A, S], vista: vistaProyecciones },
      { ruta: '/reportes', titulo: 'Reportes', icono: 'reportes', roles: [A, S], vista: vistaReportes },
    ],
  },
  {
    titulo: 'Administración',
    modulos: [{ ruta: '/usuarios', titulo: 'Usuarios y roles', icono: 'usuarios', roles: [A], vista: vistaUsuarios }],
  },
];

// Vistas dedicadas dentro de un módulo (no aparecen en el menú).
const SUBRUTAS = [
  { ruta: '/cotizador/viguetas', padre: '/cotizador', titulo: 'Cotizador · Viguetas', roles: [A, S, V], vista: vistaViguetas },
];

const permitidos = (rol) =>
  GRUPOS.map((g) => ({ ...g, modulos: g.modulos.filter((m) => m.roles.includes(rol)) })).filter(
    (g) => g.modulos.length,
  );

function iniciales(nombre) {
  return String(nombre || '?')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
}

function layout(contenedor, actual, usuario) {
  const grupos = permitidos(usuario.rol);
  contenedor.innerHTML = `
    <div class="app">
      <aside class="lateral" id="lateral">
        <div class="lateral__marca">
          <span class="marca__sello" aria-hidden="true">T</span>
          <span class="marca__texto">Triguero<small>Distribuidora</small></span>
        </div>
        <nav class="lateral__nav" aria-label="Módulos">
          ${grupos
            .map(
              (g) => `
            <div class="nav__grupo">
              ${g.titulo ? `<p class="nav__titulo">${g.titulo}</p>` : ''}
              ${g.modulos
                .map(
                  (m) => `
                <a href="#${m.ruta}" class="nav__item${m.ruta === (actual.padre || actual.ruta) ? ' es-activo' : ''}"
                   ${m.ruta === (actual.padre || actual.ruta) ? 'aria-current="page"' : ''}>
                  ${icono(m.icono)}<span>${m.tituloPor?.[usuario.rol] || m.titulo}</span>
                </a>`,
                )
                .join('')}
            </div>`,
            )
            .join('')}
        </nav>
        <button id="btn-salir" class="nav__item nav__salir" type="button">${icono('salir')}<span>Cerrar sesión</span></button>
      </aside>

      <div class="principal">
        <header class="superior">
          <button class="superior__menu" id="btn-menu" type="button" aria-label="Abrir menú" aria-controls="lateral">
            ${icono('menu')}
          </button>
          <p class="superior__ruta">${actual.titulo}</p>
          <div class="superior__der">
            <div class="chip-tc" id="chip-tc" title="Tipo de cambio oficial vigente">
              <span class="chip-tc__etq">${icono('dolar', 'ico ico--sm')} Dólar oficial</span>
              <span class="chip-tc__valor" id="tc-valor">—</span>
              <span class="chip-tc__var" id="tc-var"></span>
            </div>
            <div class="usuario">
              <span class="usuario__avatar" aria-hidden="true">${escapar(iniciales(usuario.nombre))}</span>
              <span class="usuario__datos">
                <strong>${escapar(usuario.nombre)}</strong>
                <small>${ROL_TEXTO[usuario.rol] || usuario.rol}</small>
              </span>
            </div>
          </div>
        </header>
        <main id="contenido" class="contenido" tabindex="-1"></main>
      </div>
    </div>`;

  contenedor.querySelector('#btn-salir').addEventListener('click', () => {
    sesion.cerrar();
    reiniciarApp('#/login');
  });
  contenedor.querySelector('#btn-menu').addEventListener('click', () => {
    contenedor.querySelector('.app').classList.toggle('menu-abierto');
  });

  cargarTipoCambio(contenedor);
  return contenedor.querySelector('#contenido');
}

async function cargarTipoCambio(contenedor) {
  let t = null;
  try {
    t = await api.get('/tipos-cambio/vigente');
  } catch (e) {
    if (import.meta.env.DEV && e.esDeConexion) t = panelDemo().tipoCambio;
  }
  mostrarTipoCambio(t, contenedor);
}

export function mostrarTipoCambio(t, raiz = document) {
  const valor = raiz.querySelector('#tc-valor');
  const vari = raiz.querySelector('#tc-var');
  if (!valor) return;
  if (!t) {
    valor.textContent = 'Sin registro';
    vari.textContent = '';
    return;
  }
  valor.textContent = `Bs ${tc(t.valorVenta)}`;
  const v = variacion(t.valorVenta, t.valorAnterior);
  vari.textContent = v === null ? '' : porcentaje(v, 2);
  vari.className = `chip-tc__var ${v > 0 ? 'es-sube' : v < 0 ? 'es-baja' : ''}`;
}

function resolver(contenedor) {
  const ruta = window.location.hash.replace(/^#/, '') || '/panel';

  if (ruta === '/login') {
    vistaLogin(contenedor);
    return;
  }
  const usuario = sesion.usuario;
  if (!usuario) {
    window.location.hash = '#/login';
    return;
  }
  const modulos = permitidos(usuario.rol).flatMap((g) => g.modulos);
  const sub = SUBRUTAS.find((r) => r.ruta === ruta && r.roles.includes(usuario.rol));
  const modulo = sub || modulos.find((m) => m.ruta === ruta);
  if (!modulo) {
    // Ruta de otro rol (o inexistente): se lleva al usuario a su propio inicio.
    window.location.replace(`#${modulos[0].ruta}`);
    return;
  }
  const area = layout(contenedor, modulo, usuario);
  (modulo.vista || vistaPendiente)(area, modulo, usuario);
}

export function iniciarRouter(contenedor) {
  window.addEventListener('hashchange', () => resolver(contenedor));
  resolver(contenedor);
}
