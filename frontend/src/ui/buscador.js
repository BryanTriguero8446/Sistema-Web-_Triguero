// Combobox accesible con búsqueda remota (teclado: ↑ ↓ Enter Esc).
let contador = 0;

export function crearBuscador(contenedor, { placeholder, buscar, render, alElegir, vacio = 'Sin resultados', etiqueta }) {
  const id = `buscador-${++contador}`;
  contenedor.innerHTML = `
    <div class="buscador">
      <input type="search" class="buscador__input" id="${id}" placeholder="${placeholder}"
             role="combobox" aria-expanded="false" aria-controls="${id}-lista" aria-autocomplete="list"
             ${etiqueta ? `aria-label="${etiqueta}"` : ''} autocomplete="off" />
      <ul class="buscador__lista" id="${id}-lista" role="listbox" hidden></ul>
    </div>`;
  const input = contenedor.querySelector('input');
  const lista = contenedor.querySelector('ul');
  let items = [];
  let activo = -1;
  let temporizador;
  let consulta = 0;

  const abrir = (abierto) => {
    lista.hidden = !abierto;
    input.setAttribute('aria-expanded', String(abierto));
  };

  const marcar = (i) => {
    activo = i;
    lista.querySelectorAll('[role="option"]').forEach((li, j) => {
      li.setAttribute('aria-selected', String(j === i));
      if (j === i) {
        li.scrollIntoView({ block: 'nearest' });
        input.setAttribute('aria-activedescendant', li.id);
      }
    });
  };

  const pintar = () => {
    if (!items.length) {
      lista.innerHTML = `<li class="buscador__vacio">${vacio}</li>`;
    } else {
      lista.innerHTML = items
        .map((it, i) => `<li role="option" id="${id}-op-${i}" data-i="${i}" aria-selected="false">${render(it)}</li>`)
        .join('');
    }
    abrir(true);
    marcar(items.length ? 0 : -1);
  };

  const ejecutar = async () => {
    const q = input.value.trim();
    const mia = ++consulta;
    lista.innerHTML = '<li class="buscador__vacio">Buscando…</li>';
    abrir(true);
    try {
      const r = await buscar(q);
      if (mia !== consulta) return;
      items = r || [];
      pintar();
    } catch {
      if (mia !== consulta) return;
      lista.innerHTML = '<li class="buscador__vacio">No se pudo buscar. Intente de nuevo.</li>';
    }
  };

  const elegir = (i) => {
    const it = items[i];
    if (!it) return;
    abrir(false);
    input.value = '';
    alElegir(it);
  };

  input.addEventListener('input', () => {
    clearTimeout(temporizador);
    temporizador = setTimeout(ejecutar, 220);
  });
  input.addEventListener('focus', () => {
    if (!input.value) ejecutar();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (lista.hidden) ejecutar();
      else marcar(Math.min(items.length - 1, activo + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      marcar(Math.max(0, activo - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!lista.hidden && activo >= 0) elegir(activo);
    } else if (e.key === 'Escape') {
      abrir(false);
    }
  });
  lista.addEventListener('mousedown', (e) => {
    const li = e.target.closest('[role="option"]');
    if (li) {
      e.preventDefault();
      elegir(Number(li.dataset.i));
    }
  });
  input.addEventListener('blur', () => setTimeout(() => abrir(false), 120));

  return { enfocar: () => input.focus() };
}
