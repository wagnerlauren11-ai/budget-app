import { escapeHtml } from './utils.js';

// Pop-up form. onSubmit(form) returns an error message to show, or nothing to close.
// onOpen(form, close) wires up anything extra (live fields, delete buttons).
export function openDialog({ title, body, submitLabel = 'Save', extraButtons = '', onSubmit, onOpen }) {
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
        <button type="button" class="btn secondary" data-close>Cancel</button>
        <button type="submit" class="btn">${escapeHtml(submitLabel)}</button>
      </footer>
    </form>`;
  document.body.appendChild(dlg);

  const form = dlg.querySelector('form');
  const close = () => dlg.close();
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]') || e.target === dlg) close();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const error = onSubmit(form);
    if (typeof error === 'string') form.querySelector('.form-error').textContent = error;
    else close();
  });
  onOpen?.(form, close);
  dlg.showModal();
  return { form, close };
}
