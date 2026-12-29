// Small helpers for the page.
export const $ = (id) => document.getElementById(id);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Make an element: el('button', { className: 'go' }, 'Save', child). */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('aria-') || k === 'role') node.setAttribute(k, v);
    else if (k === 'data') Object.assign(node.dataset, v);
    else node[k] = v;
  }
  node.append(...children);
  return node;
}

let timer, heldUntil = 0;
/**
 * A short message on the screen. `action` adds a button: { label, run }.
 * A warning stays up for a while, and messages without a button do not replace it.
 */
export function say(message, { action, warning = false } = {}) {
  if (!warning && !action && Date.now() < heldUntil) return;
  heldUntil = warning ? Date.now() + 4000 : 0;
  const box = $('say');
  box.replaceChildren(el('span', {}, message));
  if (action)
    box.append(
      el('button', {
        onclick: () => {
          hush();
          action.run();
        },
      }, action.label),
    );
  box.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(hush, action || warning ? 8000 : 3000);
}
/** Take the message away. With `exceptOffers`, one that offers a button stays. */
export function hush({ exceptOffers = false } = {}) {
  if (exceptOffers && $('say').querySelector('button')) return;
  heldUntil = 0;
  $('say').hidden = true;
}

export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** A button that needs a second press. The label and the question can be functions. */
export function confirmPress(button, label, question, action) {
  const reset = () => {
    button.textContent = typeof label === 'function' ? label() : label;
    delete button.dataset.armed;
  };
  button.onclick = () => {
    if (button.dataset.armed) {
      reset();
      action();
      return;
    }
    button.dataset.armed = '1';
    button.textContent = typeof question === 'function' ? question() : question;
  };
  button.onblur = reset;
  return reset; // call this when the thing being confirmed changes
}

/** Redraw a list without losing the keyboard's place. Buttons in it need a data-key. */
export function redraw(box, children) {
  const key = box.contains(document.activeElement) && document.activeElement.dataset.key;
  box.replaceChildren(...children);
  if (key) $$('[data-key]', box).find((node) => node.dataset.key === key)?.focus();
}

/** Which grid square a pointer is over, with fractions. */
export function squareAt(canvas, e, cols, rows) {
  const r = canvas.getBoundingClientRect();
  return [
    ((e.clientX - r.left - canvas.clientLeft) / canvas.clientWidth) * cols,
    ((e.clientY - r.top - canvas.clientTop) / canvas.clientHeight) * rows,
  ];
}
