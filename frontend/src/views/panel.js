import { api } from '../api/http.js';

export async function vistaPanel(area) {
  area.innerHTML = `
    <h2>Panel principal</h2>
    <section class="tarjeta">
      <h3>Estado de los servicios</h3>
      <p id="estado">Consultando…</p>
    </section>`;

  const estado = area.querySelector('#estado');
  try {
    const r = await api.get('/health');
    estado.textContent = `Backend operativo · Base de datos: ${r.baseDatos} · Tablas: ${r.tablas ?? '-'}`;
  } catch {
    estado.textContent = 'No se pudo contactar al backend.';
  }
}
