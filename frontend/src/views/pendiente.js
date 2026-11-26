export function vistaPendiente(area, modulo) {
  area.innerHTML = `
    <section class="pendiente aparece">
      <h1>${modulo.titulo}</h1>
      <div class="tarjeta vacio"><p>Este módulo se implementa en los siguientes sprints.</p></div>
    </section>`;
}
