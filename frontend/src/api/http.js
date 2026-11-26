// Cliente HTTP para la API REST /api/v1.
// Adjunta el token JWT y normaliza los errores (RFC 7807).

const BASE = import.meta.env.VITE_API_BASE || '/api/v1';
const CLAVE_TOKEN = 'triguero.token';
const CLAVE_USUARIO = 'triguero.usuario';

// En desarrollo, sin login todavía, se trabaja como administrador.
const USUARIO_DEV = { nombre: 'Administrador', rol: 'ADMINISTRADOR' };

export const sesion = {
  get token() {
    return sessionStorage.getItem(CLAVE_TOKEN);
  },
  get usuario() {
    const u = sessionStorage.getItem(CLAVE_USUARIO);
    if (u) return JSON.parse(u);
    return import.meta.env.DEV ? USUARIO_DEV : null;
  },
  guardar(token, usuario) {
    sessionStorage.setItem(CLAVE_TOKEN, token);
    if (usuario) sessionStorage.setItem(CLAVE_USUARIO, JSON.stringify(usuario));
  },
  cerrar() {
    sessionStorage.removeItem(CLAVE_TOKEN);
    sessionStorage.removeItem(CLAVE_USUARIO);
  },
};

export class ApiError extends Error {
  constructor(status, detalle) {
    super(detalle?.detail || `Error ${status}`);
    this.status = status;
    this.detalle = detalle;
  }
}

async function solicitud(metodo, ruta, cuerpo) {
  const headers = { Accept: 'application/json' };
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  if (sesion.token) headers.Authorization = `Bearer ${sesion.token}`;

  const resp = await fetch(`${BASE}${ruta}`, {
    method: metodo,
    headers,
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
  });

  if (resp.status === 401) {
    sesion.cerrar();
    window.location.hash = '#/login';
  }
  const datos = resp.status === 204 ? null : await resp.json().catch(() => null);
  if (!resp.ok) throw new ApiError(resp.status, datos);
  return datos;
}

export const api = {
  get: (ruta) => solicitud('GET', ruta),
  post: (ruta, cuerpo) => solicitud('POST', ruta, cuerpo),
  put: (ruta, cuerpo) => solicitud('PUT', ruta, cuerpo),
  patch: (ruta, cuerpo) => solicitud('PATCH', ruta, cuerpo),
};
