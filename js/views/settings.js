import { formatDate, toast, download, escapeHtml } from '../utils.js';

const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'AUD', 'MXN'];

export function renderSettings(main, store) {
  const s = store.state.settings;
  const lastBackup = s.lastBackupAt;

  main.innerHTML = `
    <header class="page-header"><h1>Settings</h1></header>

    <section class="card">
      <h2>Preferences</h2>
      <div class="form-grid">
        <label class="field">Currency
          <select id="set-currency">
            ${CURRENCIES.map((c) => `<option value="${c}" ${c === s.currency ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
        </label>
        <label class="field">Week starts on
          <select id="set-week">
            <option value="0" ${s.weekStart === 0 ? 'selected' : ''}>Sunday</option>
            <option value="1" ${s.weekStart === 1 ? 'selected' : ''}>Monday</option>
          </select>
        </label>
        <label class="field">Appearance
          <select id="set-theme">
            <option value="system" ${s.theme === 'system' ? 'selected' : ''}>Match device</option>
            <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Light</option>
            <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Dark</option>
          </select>
        </label>
      </div>
    </section>

    <section class="card">
      <h2>Backup</h2>
      <p class="muted">Your data is stored only in this browser on this device. Download a backup regularly and keep it somewhere safe, such as iCloud Drive or Google Drive. You can also use a backup to move your data to another device.</p>
      <p class="muted">Last backup: <strong>${escapeHtml(lastBackup ? formatDate(lastBackup) : 'never')}</strong></p>
      <div class="btn-row">
        <button class="btn" id="btn-export" type="button">Download backup</button>
        <label class="btn secondary" for="file-import">Restore from backup</label>
        <input class="visually-hidden" type="file" id="file-import" accept="application/json,.json">
      </div>
    </section>

    <section class="card">
      <h2>Erase all data</h2>
      <p class="muted">Deletes everything in this app on this device. Download a backup first if you might want it back.</p>
      <div class="btn-row">
        <button class="btn danger" id="btn-reset" type="button">Erase all data</button>
      </div>
    </section>
  `;

  const setSetting = (key, value) => store.update((st) => { st.settings[key] = value; });

  main.querySelector('#set-currency').addEventListener('change', (e) => setSetting('currency', e.target.value));
  main.querySelector('#set-week').addEventListener('change', (e) => setSetting('weekStart', Number(e.target.value)));
  main.querySelector('#set-theme').addEventListener('change', (e) => setSetting('theme', e.target.value));

  main.querySelector('#btn-export').addEventListener('click', () => {
    const stamp = new Date().toISOString().slice(0, 10);
    store.update((st) => { st.settings.lastBackupAt = new Date().toISOString(); });
    download(`budget-backup-${stamp}.json`, store.exportJSON());
    toast('Backup downloaded');
  });

  main.querySelector('#file-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!confirm(`Replace all current data with the backup "${file.name}"? This cannot be undone.`)) return;
    try {
      store.importJSON(await file.text());
      toast('Backup restored');
    } catch (err) {
      toast(err instanceof SyntaxError ? 'That file could not be read as a backup.' : err.message);
    }
  });

  main.querySelector('#btn-reset').addEventListener('click', () => {
    if (!confirm('Erase all data in this app on this device? This cannot be undone.')) return;
    store.reset();
    toast('All data erased');
  });
}
