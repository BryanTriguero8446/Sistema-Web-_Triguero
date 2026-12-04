import { api, sesion, reiniciarApp } from '../api/http.js';

export function vistaLogin(contenedor) {
  contenedor.innerHTML = `
    <div class="login">
      <section class="login__marca" aria-hidden="true">
        <span class="marca__sello marca__sello--grande">T</span>
        <p class="login__lema">Gestión comercial y operativa<br/>de materiales de construcción</p>
        <p class="login__pie">Distribuidora Triguero · El Alto</p>
      </section>
      <section class="login__panel">
        <form id="form-login" class="login__form aparece" novalidate>
          <div>
            <h1>Iniciar sesión</h1>
            <p class="sub">Ingrese con su usuario asignado.</p>
          </div>
          <label>Usuario
            <input name="username" autocomplete="username" required autofocus />
          </label>
          <label>Contraseña
            <input name="password" type="password" autocomplete="current-password" required />
          </label>
          <p id="error" class="error" role="alert" hidden></p>
          <button type="submit" class="boton boton--bloque" id="btn-ingresar">Ingresar</button>
        </form>
      </section>
    </div>`;

  const form = contenedor.querySelector('#form-login');
  const error = contenedor.querySelector('#error');
  const boton = contenedor.querySelector('#btn-ingresar');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.hidden = true;
    const datos = Object.fromEntries(new FormData(form));
    if (!datos.username.trim() || !datos.password) {
      error.textContent = 'Ingrese su usuario y contraseña.';
      error.hidden = false;
      return;
    }
    boton.disabled = true;
    boton.textContent = 'Ingresando…';
    try {
      const r = await api.post('/auth/login', datos);
      sesion.guardar(r.token, r.usuario, r.expira);
      // Recarga completa: el nuevo usuario empieza sin filtros ni pantallas de la sesión anterior.
      reiniciarApp('#/panel');
    } catch (err) {
      // Mensaje genérico ante credenciales inválidas (Tabla 46).
      error.textContent = err.esDeConexion
        ? 'No se pudo conectar con el servidor. Intente nuevamente.'
        : 'Usuario o contraseña incorrectos.';
      error.hidden = false;
      boton.disabled = false;
      boton.textContent = 'Ingresar';
    }
  });
}
