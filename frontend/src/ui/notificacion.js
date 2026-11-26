// Avisos breves en la esquina inferior (visibilidad del estado del sistema).
let zona;

export function notificar(texto, tipo = 'ok', ms = 3800) {
  if (!zona) {
    zona = document.createElement('div');
    zona.className = 'notificaciones';
    zona.setAttribute('role', 'status');
    zona.setAttribute('aria-live', 'polite');
    document.body.append(zona);
  }
  const n = document.createElement('div');
  n.className = `notificacion notificacion--${tipo}`;
  n.textContent = texto;
  zona.append(n);
  setTimeout(() => {
    n.classList.add('es-saliendo');
    n.addEventListener('animationend', () => n.remove(), { once: true });
    setTimeout(() => n.remove(), 600);
  }, ms);
}
