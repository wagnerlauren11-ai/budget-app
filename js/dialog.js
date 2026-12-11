import { escapeHtml } from './utils.js';

// Pop-up form. onSubmit(form) returns an error message to show, or nothing to close.
// onOpen(form, close) wires up anything extra (live fields, delete buttons).
// Boxes to highlight in the next form that opens (used by "Needs attention" links).
let pendingHighlight = [];
export function highlightNext(fields) { pendingHighlight = fields || []; }

function applyHighlight(form, fields) {
  let first = null;
  for (const name of fields) {
    const el = form.elements[name];
    const input = el instanceof RadioNodeList ? el[0] : el;
    if (!input) continue;
    const wrap = input.closest('label.field, .field') || input;
    wrap.hidden = false;
    wrap.classList.add('needs-fill');
    if (!wrap.querySelector('.fill-badge')) wrap.insertAdjacentHTML('afterbegin', '<span class="fill-badge">Fill this in</span>');
    const clear = () => { wrap.classList.remove('needs-fill'); wrap.querySelector('.fill-badge')?.remove(); };
    input.addEventListener('input', clear, { once: true });
    input.addEventListener('change', clear, { once: true });
    first = first || input;
  }
  if (first) {
    // Hidden sections (like the credit card fields) are shown above, then scroll and focus.
    setTimeout(() => { first.scrollIntoView({ block: 'center' }); first.focus({ preventScroll: true }); }, 120);
  }
}

// cancelLabel: text for the Cancel button, or null to hide it.
// onClose(reason): 'submit' | 'cancel' | 'dismiss' (closed with × or by tapping outside).
export function openDialog({ title, body, submitLabel = 'Save', cancelLabel = 'Cancel', extraButtons = '', onSubmit, onOpen, onClose }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dialog';
  dlg.innerHTML = `
    <form novalidate>
      <header class="dialog-head">
        <h2>${escapeHtml(title)}</h2>
        <button type="button" class="icon-btn" data-close aria-label="Close">&times;</button>
      </header>
      <div class="dialog-body">${body}</div>
      <p class="form-error" role="alert"></p>
      <footer class="dialog-foot">
        ${extraButtons}
        <span class="spacer"></span>
        ${cancelLabel === null ? '' : `<button type="button" class="btn secondary" data-close data-cancel>${escapeHtml(cancelLabel)}</button>`}
        <button type="submit" class="btn">${escapeHtml(submitLabel)}</button>
      </footer>
    </form>`;
  document.body.appendChild(dlg);

  const form = dlg.querySelector('form');
  let reason = 'dismiss';
  const close = () => dlg.close();
  dlg.addEventListener('close', () => { dlg.remove(); onClose?.(reason); });
  dlg.addEventListener('click', (e) => {
    if (e.target.closest('[data-cancel]')) reason = 'cancel';
    if (e.target.closest('[data-close]') || e.target === dlg) close();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const error = onSubmit(form);
    if (typeof error === 'string') form.querySelector('.form-error').textContent = error;
    else { reason = 'submit'; close(); }
  });
  onOpen?.(form, close);
  dlg.showModal();
  if (pendingHighlight.length) {
    applyHighlight(form, pendingHighlight);
    pendingHighlight = [];
  }
  return { form, close };
}
