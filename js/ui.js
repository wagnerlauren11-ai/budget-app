// Small shared UI pieces.
import { escapeHtml } from './utils.js';
import { monthKey, monthLabel } from './finance.js';

export function monthNav(mKey) {
  const current = mKey === monthKey(new Date());
  return `
    <div class="period-nav">
      <button type="button" class="icon-btn" data-action="month-prev" aria-label="Previous month">&#8249;</button>
      <span class="period-label">${monthLabel(mKey)}</span>
      <button type="button" class="icon-btn" data-action="month-next" aria-label="Next month">&#8250;</button>
      ${current ? '' : '<button type="button" class="btn-link" data-action="month-today">This month</button>'}
    </div>`;
}

// tone: 'ok' | 'warn' | 'over' | 'neutral'
export function progress(pct, tone = 'ok', label = '') {
  const w = Math.max(0, Math.min(1, pct || 0)) * 100;
  return `<span class="progress ${tone}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(w)}"${label ? ` aria-label="${escapeHtml(label)}"` : ''}><span style="width:${w}%"></span></span>`;
}

export function tabs(base, items, active) {
  return `
    <nav class="subtabs" aria-label="Sections">
      ${items.map(([id, label]) => `<a href="#/${base}/${id}" class="subtab${id === active ? ' active' : ''}"${id === active ? ' aria-current="page"' : ''}>${escapeHtml(label)}</a>`).join('')}
    </nav>`;
}

export function options(list, selected, { empty } = {}) {
  return (empty != null ? `<option value="">${escapeHtml(empty)}</option>` : '')
    + list.map((x) => `<option value="${escapeHtml(x.id)}" ${x.id === selected ? 'selected' : ''}>${escapeHtml(x.name)}</option>`).join('');
}

export function statusChip(status) {
  const map = {
    paid: ['Paid', 'ok'],
    received: ['Received', 'ok'],
    overdue: ['Overdue', 'over'],
    soon: ['Due soon', 'warn'],
    upcoming: ['Upcoming', 'neutral'],
  };
  const [text, tone] = map[status] || [status, 'neutral'];
  const icon = { ok: '&#10003;', over: '!', warn: '&#9201;', neutral: '' }[tone];
  return `<span class="chip ${tone}">${icon ? `<span aria-hidden="true">${icon}</span> ` : ''}${text}</span>`;
}

export const numberValue = (v) => (v === '' || v == null ? null : Number(v));

// Circular progress. pct 0–1; center shows `big` over `small`. Turns green with a check when done.
export function ring(pct, { big = '', small = '', done = false, size = 132, label = '' } = {}) {
  const p = Math.max(0, Math.min(1, pct || 0));
  const r = 54;
  const c = 2 * Math.PI * r;
  return `
    <div class="ring${done ? ' done' : ''}" style="width:${size}px;height:${size}px" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p * 100)}"${label ? ` aria-label="${escapeHtml(label)}"` : ''}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle class="ring-track" cx="60" cy="60" r="${r}"></circle>
        <circle class="ring-fill" cx="60" cy="60" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - p)).toFixed(2)}"></circle>
      </svg>
      <span class="ring-center">
        ${done ? '<span class="ring-check" aria-hidden="true">&#10003;</span>' : ''}
        <span class="ring-big">${big}</span>
        <span class="ring-small">${small}</span>
      </span>
    </div>`;
}
