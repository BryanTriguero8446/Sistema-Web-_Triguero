// Formatos en español de Bolivia.
const nf2 = new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 0 });
const nfCant = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 });

export const bs = (v) => `Bs ${nf2.format(Number(v) || 0)}`;
export const bsCorto = (v) => `Bs ${nf0.format(Number(v) || 0)}`;
export const cantidad = (v) => nfCant.format(Number(v) || 0);
export const tc = (v) => new Intl.NumberFormat('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(Number(v) || 0);

export function porcentaje(v, decimales = 1) {
  const n = Number(v) || 0;
  const signo = n > 0 ? '+' : n < 0 ? '−' : '';
  return `${signo}${Math.abs(n).toFixed(decimales).replace('.', ',')} %`;
}

export function variacion(actual, anterior) {
  const a = Number(actual) || 0;
  const b = Number(anterior) || 0;
  if (b === 0) return null;
  return ((a - b) / b) * 100;
}

const fLarga = new Intl.DateTimeFormat('es-BO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fCorta = new Intl.DateTimeFormat('es-BO', { day: 'numeric', month: 'short' });
const fDia = new Intl.DateTimeFormat('es-BO', { weekday: 'short' });

// Las fechas ISO (yyyy-mm-dd) se interpretan en hora local, no UTC.
const local = (iso) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const fechaLarga = (iso) => {
  const t = fLarga.format(local(iso));
  return t.charAt(0).toUpperCase() + t.slice(1);
};
export const fechaCorta = (iso) => fCorta.format(local(iso)).replace('.', '');
export const diaSemana = (iso) => fDia.format(local(iso)).replace('.', '');

export function saludo(fecha = new Date()) {
  const h = fecha.getHours();
  if (h < 12) return 'Buenos días';
  if (h < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

export const escapar = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
