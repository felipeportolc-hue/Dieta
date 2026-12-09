// Ajudantes de tela: criar elementos e abrir painéis de baixo para cima.

/** h('button', { class: 'x', onclick }, 'texto', filho) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

export const fmt = (n, d = 0) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: d, minimumFractionDigits: d });

/** Painel inferior. `render(close)` devolve o conteúdo; chamar `refresh()` desenha de novo. */
export function sheet(title, render, onClose) {
  const body = h('div', { class: 'sheet-body' });
  const close = () => {
    backdrop.remove();
    onClose?.();
  };
  const refresh = () => body.replaceChildren(...[render(close, refresh)].flat().filter((c) => c != null && c !== false));
  const backdrop = h('div', { class: 'backdrop', onclick: (e) => e.target === backdrop && close() },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': title },
      h('div', { class: 'sheet-head' }, h('h2', {}, title), h('button', { class: 'icon', 'aria-label': 'Fechar', onclick: close }, '✕')),
      body));
  document.body.append(backdrop);
  refresh();
  return { close, refresh };
}

export function toast(text) {
  const el = h('div', { class: 'toast', role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.remove(), 3500);
}

/** Campo numérico com teclado decimal. */
export const numInput = (attrs) => h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', ...attrs });
