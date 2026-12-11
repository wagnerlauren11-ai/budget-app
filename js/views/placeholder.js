import { escapeHtml } from '../utils.js';

// Stand-in screen for sections that are not built yet.
export function placeholder(title, phase, features) {
  return (main) => {
    main.innerHTML = `
      <header class="page-header"><h1>${escapeHtml(title)}</h1></header>
      <section class="card empty">
        <p class="eyebrow">Coming in Phase ${phase}</p>
        <ul class="feature-list">
          ${features.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}
        </ul>
      </section>
    `;
  };
}
