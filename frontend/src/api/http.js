// Cliente HTTP para la API REST /api/v1.
// Adjunta el token JWT y normaliza los errores (RFC 7807).

const BASE = import.meta.env.VITE_API_BASE || '/api/v1';
const CLAVE_TOKEN = 'triguero.token';
const CLAVE_USUARIO = 'triguero.usuario';
const CLAVE_EXPIRA = 'triguero.expira';

export const sesion = {
  get token() {
    const exp = Number(sessionStorage.getItem(CLAVE_EXPIRA) || 0);
    if (exp && Date.now() > exp) {
      this.cerrar();
      return null;
    }
    return sessionStorage.getItem(CLAVE_TOKEN);
  },
  get usuario() {
    if (!this.token) return null;
    const u = sessionStorage.getItem(CLAVE_USUARIO);
    return u ? JSON.parse(u) : null;
  },
  guardar(token, usuario, expira) {
    sessionStorage.setItem(CLAVE_TOKEN, token);
    sessionStorage.setItem(CLAVE_USUARIO, JSON.stringify(usuario));
    if (expira) sessionStorage.setItem(CLAVE_EXPIRA, String(new Date(expira).getTime()));
  },
  cerrar() {
    sessionStorage.removeItem(CLAVE_TOKEN);
    sessionStorage.removeItem(CLAVE_USUARIO);
    sessionStorage.removeItem(CLAVE_EXPIRA);
  },
};

/**
 * Recarga la aplicación en la ruta indicada. Se usa al iniciar y cerrar sesión
 * para que cada usuario (y su rol) empiece con el estado de pantalla limpio.
 */
export function reiniciarApp(ruta) {
  window.location.replace(`${window.location.pathname}${window.location.search}${ruta}`);
  window.location.reload();
}

export class ApiError extends Error {
  constructor(status, detalle) {
    super(detalle?.detail || (status ? `Error ${status}` : 'No se pudo conectar con el servidor'));
    this.status = status;
    this.detalle = detalle;
  }
  /** Errores de red o del servidor (no de validación ni de permisos). */
  get esDeConexion() {
    return !this.status || this.status >= 500;
  }
}

async function solicitud(metodo, ruta, cuerpo, { comoBlob = false } = {}) {
  const headers = { Accept: comoBlob ? 'application/pdf' : 'application/json' };
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  const token = sesion.token;
  if (token) headers.Authorization = `Bearer ${token}`;

  let resp;
  try {
    resp = await fetch(`${BASE}${ruta}`, {
      method: metodo,
      headers,
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    });
  } catch {
    throw new ApiError(0, null);
  }

  if (resp.status === 401 && !ruta.startsWith('/auth/')) {
    sesion.cerrar();
    reiniciarApp('#/login');
  }
  if (!resp.ok) {
    const det = await resp.json().catch(() => null);
    throw new ApiError(resp.status, det);
  }
  if (comoBlob) return resp.blob();
  return resp.status === 204 ? null : resp.json().catch(() => null);
}

export const api = {
  get: (ruta) => solicitud('GET', ruta),
  post: (ruta, cuerpo) => solicitud('POST', ruta, cuerpo ?? {}),
  put: (ruta, cuerpo) => solicitud('PUT', ruta, cuerpo ?? {}),
  patch: (ruta, cuerpo) => solicitud('PATCH', ruta, cuerpo ?? {}),
  blob: (ruta) => solicitud('GET', ruta, undefined, { comoBlob: true }),
};

/** Descarga un archivo protegido (p. ej. PDF) con el token de la sesión. */
export async function descargar(ruta, nombre) {
  const blob = await api.blob(ruta);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
