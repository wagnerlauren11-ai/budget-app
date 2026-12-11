// Lightweight HTML bar charts with hover/tap tooltips. No outside libraries.
import { escapeHtml } from './utils.js';

function niceStep(max) {
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/*
  buckets: [{ label, showLabel, title, tip (HTML), total, segments: [{ value, color }] }]
  Segments stack bottom-up in the order given.
*/
export function barChart({ buckets, format, tickFormat = format, label }) {
  const max = Math.max(0, ...buckets.map((b) => b.total));
  if (max <= 0) return '<p class="chart-empty muted">Nothing recorded in this period.</p>';
  const step = niceStep(max);
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);

  return `
    <div class="bar-chart" role="group" aria-label="${escapeHtml(label)}">
      <div class="bc-plot">
        ${ticks.map((v) => `
          <div class="bc-gridline${v === 0 ? ' base' : ''}" style="bottom:${(v / top) * 100}%">
            <span class="bc-tick">${escapeHtml(tickFormat(v))}</span>
          </div>`).join('')}
        <div class="bc-bars">
          ${buckets.map((b) => `
            <button type="button" class="bc-col" data-tip-html="${escapeHtml(b.tip)}"
              aria-label="${escapeHtml(`${b.title}: ${format(b.total)}`)}">
              <span class="bc-stack" style="height:${(b.total / top) * 100}%">
                ${b.segments.filter((s) => s.value > 0).map((s) => `<span class="bc-seg" style="flex-grow:${s.value};background:${s.color}"></span>`).join('')}
              </span>
            </button>`).join('')}
        </div>
      </div>
      <div class="bc-xlabels" aria-hidden="true">
        ${buckets.map((b) => `<span>${b.showLabel === false ? '' : escapeHtml(b.label)}</span>`).join('')}
      </div>
    </div>`;
}

export function legend(series) {
  if (series.length < 2) return '';
  return `<div class="legend">${series.map((s) => `
    <span class="legend-item"><span class="swatch" style="background:${s.color}"></span>${escapeHtml(s.name)}</span>`).join('')}
  </div>`;
}

export function tipRow(color, name, value) {
  return `<div class="tip-row"><span class="swatch" style="background:${color}"></span><span>${escapeHtml(name)}</span><strong>${escapeHtml(value)}</strong></div>`;
}

// ---- Tooltip (one shared element, wired once) ----
let tipEl;
let tipFor = null;

function showTip(target) {
  if (!tipEl) {
    tipEl = document.createElement('div');
    tipEl.className = 'chart-tip';
    tipEl.setAttribute('role', 'tooltip');
    document.body.appendChild(tipEl);
  }
  tipFor = target;
  tipEl.innerHTML = target.dataset.tipHtml;
  tipEl.classList.add('show');
  const r = target.getBoundingClientRect();
  const w = tipEl.offsetWidth;
  const h = tipEl.offsetHeight;
  const x = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
  let y = r.top - h - 8;
  if (y < 8) y = Math.min(r.bottom + 8, innerHeight - h - 8);
  tipEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  document.querySelectorAll('.bc-col.hover').forEach((el) => el.classList.remove('hover'));
  target.classList.add('hover');
}

function hideTip() {
  tipFor?.classList.remove('hover');
  tipFor = null;
  tipEl?.classList.remove('show');
}

const tipTarget = (e) => e.target.closest?.('[data-tip-html]');

document.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'mouse' && tipTarget(e)) showTip(tipTarget(e));
});
document.addEventListener('pointerout', (e) => {
  if (e.pointerType === 'mouse' && tipTarget(e) && !e.relatedTarget?.closest?.('[data-tip-html]')) hideTip();
});
document.addEventListener('click', (e) => {
  const t = tipTarget(e);
  if (t && t !== tipFor) showTip(t);
  else if (!t || e.pointerType !== 'mouse') hideTip();
});
// Keyboard focus only; taps are handled by click above.
document.addEventListener('focusin', (e) => {
  const t = tipTarget(e);
  if (t && t.matches(':focus-visible')) showTip(t);
  else if (!t) hideTip();
});
window.addEventListener('scroll', hideTip, { passive: true });
window.addEventListener('hashchange', hideTip);
