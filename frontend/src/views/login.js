import { api, sesion } from '../api/http.js';

export function vistaLogin(contenedor) {
  contenedor.innerHTML = `
    <div class="login">
      <form id="form-login" class="tarjeta" novalidate>
        <h1>Distribuidora Triguero</h1>
        <p class="sub">Sistema de gestión comercial y operativa</p>
        <label>Usuario <input name="username" autocomplete="username" required /></label>
        <label>Contraseña <input name="password" type="password" autocomplete="current-password" required /></label>
        <p id="error" class="error" hidden></p>
        <button type="submit">Ingresar</button>
      </form>
    </div>`;

  const form = contenedor.querySelector('#form-login');
  const error = contenedor.querySelector('#error');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.hidden = true;
    const datos = Object.fromEntries(new FormData(form));
    try {
      const r = await api.post('/auth/login', datos);
      sesion.guardar(r.token, r.usuario);
      window.location.hash = '#/panel';
    } catch {
      // Mensaje genérico ante credenciales inválidas (Tabla 46).
      error.textContent = 'Usuario o contraseña incorrectos.';
      error.hidden = false;
    }
  });
}
