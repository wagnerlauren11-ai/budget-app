import { formatDate, toast, download, escapeHtml, uid } from '../utils.js';
import { encryptBackup, decryptBackup, isEncryptedBackup } from '../backupcrypto.js';
import { openDialog } from '../dialog.js';
import { registerFixer } from '../attention.js';
import { mergeSetup } from '../setup.js';
import { versionLabel } from '../version.js';
import { SCHEMES, swatch } from '../schemes.js';
import { askPermission, permission, checkReminders, notificationsSupported } from '../reminders.js';

const CURRENCIES = ['USD', 'CAD', 'EUR', 'GBP', 'AUD', 'MXN'];
function remindStatus(s) {
  if (s.remindDays == null) return 'Turn this on to get a notification when a bill or subscription is coming up or overdue.';
  const p = permission();
  if (p === 'unsupported') return 'This browser can\'t show notifications. On iPhone, open the app from its Home Screen icon (iOS 16.4 or later). The app icon badge and the Needs attention list on Home still show what\'s due.';
  if (p === 'denied') return 'Notifications are blocked. To allow them on iPhone: Settings › Notifications › Budget. The Needs attention list on Home still shows what\'s due.';
  if (p === 'default') return 'Pick an option again and tap Allow when asked.';
  return 'On. Reminders appear when you open the app (phones can\'t wake a web app on a schedule), and the app icon shows a badge with the number of bills due.';
}

const DAYS = Array.from({ length: 7 }, (_, i) => new Date(2026, 0, 4 + i).toLocaleDateString(undefined, { weekday: 'long' }));

// Show password tick box: switches the password boxes between dots and plain text.
function wireShowPw(form) {
  form.querySelector('[data-show-pw]')?.addEventListener('change', (e) => {
    for (const i of form.querySelectorAll('input[name=pw], input[name=pw2]')) i.type = e.target.checked ? 'text' : 'password';
  });
}

export function renderSettings(main, store) {
  const s = store.state.settings;
  const sources = store.state.incomeSources;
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
            ${[6, 0, 1].map((d) => `<option value="${d}" ${s.weekStart === d ? 'selected' : ''}>${DAYS[d]}</option>`).join('')}
          </select>
        </label>
        <label class="field">Transfer reminder day
          <select id="set-transfer">
            <option value="" ${s.transferDay == null ? 'selected' : ''}>No reminder</option>
            ${DAYS.map((d, i) => `<option value="${i}" ${s.transferDay === i ? 'selected' : ''}>${d}</option>`).join('')}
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
      <p class="muted small">The week start is used for weekly goals and reports. On the reminder day, Home reminds you to move money out of your work account.</p>
    </section>


    <section class="card">
      <h2>Color scheme</h2>
      <div class="scheme-grid" role="radiogroup" aria-label="Color scheme">
        ${SCHEMES.map((x) => {
          const sw = swatch(x);
          const on = (s.colorScheme || 'teal') === x.id;
          return `<button type="button" class="scheme${on ? ' active' : ''}" role="radio" aria-checked="${on}" data-scheme="${x.id}">
            <span class="scheme-dot" style="--sw-light:${sw.light};--sw-dark:${sw.dark};--sw-soft:${sw.soft}" aria-hidden="true"></span>
            <span class="scheme-name">${x.name}</span>
          </button>`;
        }).join('')}
      </div>
      <p class="muted small">Changes buttons, highlights and background tint. Works with Light, Dark or Match device above. Chart and warning colors stay the same.</p>
    </section>

    <section class="card">
      <h2>Bill reminders</h2>
      <label class="field">Remind me about bills
        <select id="set-remind">
          ${[[null, 'Off'], [0, 'On the due date'], [1, '1 day before'], [2, '2 days before'], [3, '3 days before'], [7, 'A week before']].map(([v, l]) => `<option value="${v ?? ''}" ${(s.remindDays ?? null) === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select>
      </label>
      <p class="muted small" id="remind-status">${remindStatus(s)}</p>
      ${s.remindDays != null && permission() === 'granted' ? '<div class="btn-row"><button class="btn secondary" type="button" id="btn-test-remind">Send a test reminder</button></div>' : ''}
    </section>

    <section class="card">
      <div class="card-head">
        <h2>Category rules</h2>
        <button class="btn secondary" type="button" data-action="add-rule">Add</button>
      </div>
      ${(store.state.categoryRules || []).length ? [...store.state.categoryRules].sort((a, b) => a.match.localeCompare(b.match)).map((r) => `
        <div class="entry-row rule-row">
          <span class="entry-main"><span class="entry-title">${escapeHtml(r.match.replace(/\b[a-z]/g, (c) => c.toUpperCase()))}</span><span class="entry-sub muted">Filed under ${escapeHtml(store.state.categories.find((c) => c.id === r.category)?.name || 'Other')}</span></span>
          <button type="button" class="btn-link" data-action="edit-rule" data-id="${r.id}">Edit</button>
          <button type="button" class="icon-btn" data-action="delete-rule" data-id="${r.id}" aria-label="Delete rule for ${escapeHtml(r.match)}">&times;</button>
        </div>`).join('') : '<p class="muted">No rules yet. When you change a category while reviewing a bank import, you can save it as a rule here.</p>'}
      <p class="muted small">Imported transactions whose description contains the store name are filed in that category.</p>
    </section>

    <section class="card">
      <h2>Store names</h2>
      ${(store.state.payeeNames || []).length ? [...store.state.payeeNames].sort((a, b) => a.to.localeCompare(b.to)).map((r) => `
        <div class="entry-row rule-row">
          <span class="entry-main"><span class="entry-title">${escapeHtml(r.to)}</span><span class="entry-sub muted">Replaces “${escapeHtml(r.from)}”</span></span>
          <button type="button" class="icon-btn" data-action="delete-name" data-id="${r.id}" aria-label="Stop renaming ${escapeHtml(r.from)}">&times;</button>
        </div>`).join('') : '<p class="muted">No renamed stores yet. Edit a transaction and change its description to rename that store everywhere.</p>'}
      <p class="muted small">Bank imports with the old name get the new one.</p>
    </section>

    <section class="card">
      <div class="card-head">
        <h2>Income sources</h2>
        <button class="btn secondary" type="button" data-action="add-source">Add</button>
      </div>
      ${sources.map((x) => `
        <button type="button" class="entry-row" data-action="edit-source" data-id="${x.id}">
          <span class="entry-main"><span class="entry-title">${escapeHtml(x.name)}</span></span>
          <span aria-hidden="true">&#8250;</span>
        </button>`).join('')}
      <p class="muted small">Used to label money coming in. Time-tracked earnings are grouped by project.</p>
    </section>

    <section class="card">
      <h2>Backup</h2>
      <p class="muted">Your data is stored only in this browser on this device. Download a backup regularly and keep it somewhere safe, such as iCloud Drive. Each backup is locked with a password you choose (the app never stores it, so don't forget it). Restore it on any device, including your computer, by choosing the file and typing the password. Older unlocked backups still restore normally.</p>
      <p class="muted">Last backup: <strong>${escapeHtml(lastBackup ? formatDate(lastBackup) : 'never')}</strong></p>
      <div class="btn-row">
        <button class="btn" id="btn-export" type="button">Download backup</button>
        <label class="btn secondary" for="file-import">Restore from backup</label>
        <input class="visually-hidden" type="file" id="file-import" accept="application/json,.json">
      </div>
    </section>

    <section class="card">
      <h2>Import setup file</h2>
      <p class="muted">Adds accounts, cards, projects, bills, subscriptions, debts and goals from a setup file. Nothing you already have is changed or removed, and items with the same name are skipped.</p>
      <div class="btn-row">
        <label class="btn secondary" for="file-setup">Import setup file</label>
        <input class="visually-hidden" type="file" id="file-setup" accept="application/json,.json">
      </div>
    </section>

    <section class="card">
      <h2>Erase all data</h2>
      <p class="muted">Deletes everything in this app on this device. Download a backup first if you might want it back.</p>
      <div class="btn-row">
        <button class="btn danger" id="btn-reset" type="button">Erase all data</button>
      </div>
    </section>

    <p class="app-version">${versionLabel()}</p>
  `;

  const setSetting = (key, value) => store.update((st) => { st.settings[key] = value; });

  main.querySelector('#set-currency').addEventListener('change', (e) => setSetting('currency', e.target.value));
  main.querySelector('#set-week').addEventListener('change', (e) => setSetting('weekStart', Number(e.target.value)));
  main.querySelector('#set-transfer').addEventListener('change', (e) => setSetting('transferDay', e.target.value === '' ? null : Number(e.target.value)));
  main.querySelector('#set-theme').addEventListener('change', (e) => setSetting('theme', e.target.value));
  main.querySelector('#set-remind').addEventListener('change', async (e) => {
    const v = e.target.value === '' ? null : Number(e.target.value);
    if (v != null) {
      const p = await askPermission();
      if (p === 'denied') toast('Notifications are blocked for this app. The Home screen badge and Needs attention list still work.');
    }
    setSetting('remindDays', v);
    checkReminders(store.state);
  });
  main.querySelector('#btn-test-remind')?.addEventListener('click', async () => {
    const reg = await navigator.serviceWorker?.getRegistration?.();
    const opts = { body: 'Reminders are working. You\'ll see one when a bill is coming up.', icon: 'icons/icon-192.png', tag: 'test' };
    if (reg?.showNotification) reg.showNotification('Budget', opts); else new Notification('Budget', opts);
  });

  main.onclick = (ev) => {
    const btn = ev.target.closest('[data-action], [data-scheme]');
    if (!btn || !main.contains(btn)) return;
    if (btn.dataset.scheme) setSetting('colorScheme', btn.dataset.scheme);
    if (btn.dataset.action === 'add-rule') ruleDialog(store);
    if (btn.dataset.action === 'edit-rule') ruleDialog(store, store.state.categoryRules.find((r) => r.id === btn.dataset.id));
    if (btn.dataset.action === 'delete-rule') {
      const r = store.state.categoryRules.find((x) => x.id === btn.dataset.id);
      if (confirm(`Delete the rule for "${r.match}"? Transactions already filed stay where they are.`)) {
        store.update((st) => { st.categoryRules = st.categoryRules.filter((x) => x.id !== r.id); });
        toast('Rule deleted');
      }
    }
    if (btn.dataset.action === 'delete-name') {
      const r = store.state.payeeNames.find((x) => x.id === btn.dataset.id);
      if (confirm(`Stop renaming "${r.from}" to "${r.to}"? Transactions already renamed keep the new name.`)) {
        store.update((st) => { st.payeeNames = st.payeeNames.filter((x) => x.id !== r.id); });
        toast('Removed');
      }
    }
    if (btn.dataset.action === 'add-source') sourceDialog(store);
    if (btn.dataset.action === 'edit-source') sourceDialog(store, store.state.incomeSources.find((x) => x.id === btn.dataset.id));
  };

  main.querySelector('#btn-export').addEventListener('click', () => {
    openDialog({
      title: 'Password for this backup',
      submitLabel: 'Download',
      body: `
        <p class="muted">The backup file is locked with this password. You need it to open the backup on your computer or to restore it. <strong>If you forget it, the backup cannot be opened.</strong></p>
        <label class="field">Password<input name="pw" type="password" autocomplete="new-password" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="At least 6 characters"></label>
        <label class="field">Type it again<input name="pw2" type="password" autocomplete="new-password" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
        <label class="check"><input type="checkbox" name="show" data-show-pw> Show password</label>`,
      onOpen: wireShowPw,
      onSubmit(form) {
        const pw = form.elements.pw.value;
        if (pw.length < 6) return 'Use at least 6 characters.';
        if (pw !== form.elements.pw2.value) return 'The two passwords do not match.';
        const stamp = new Date().toISOString().slice(0, 10);
        encryptBackup(store.exportJSON(), pw).then((out) => {
          store.update((st) => { st.settings.lastBackupAt = new Date().toISOString(); }, { silent: true });
          download(`budget-backup-${stamp}.locked.json`, out);
          toast('Locked backup downloaded');
        }, () => toast('Could not make the backup.'));
        return undefined;
      },
    });
  });

  main.querySelector('#file-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    const restore = (json) => {
      if (!confirm(`Replace all current data with the backup "${file.name}"? This cannot be undone.`)) return;
      try {
        store.importJSON(json);
        toast('Backup restored');
      } catch (err) {
        toast(err instanceof SyntaxError ? 'That file could not be read as a backup.' : err.message);
      }
    };
    if (!isEncryptedBackup(text)) { restore(text); return; }
    openDialog({
      title: 'Backup password',
      submitLabel: 'Unlock',
      body: '<label class="field">Password<input name="pw" type="password" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false"></label>\n        <label class="check"><input type="checkbox" name="show" data-show-pw> Show password</label>',
      onOpen: wireShowPw,
      onSubmit(form) {
        const err = form.querySelector('.form-error');
        decryptBackup(text, form.elements.pw.value).then((json) => {
          form.closest('dialog').close();
          restore(json);
        }, (x) => { err.textContent = x.message; });
        return 'Checking…';
      },
    });
  });

  main.querySelector('#file-setup').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const added = mergeSetup(store, JSON.parse(await file.text()));
      toast(added ? `Added ${added} item${added === 1 ? '' : 's'} from the setup file` : 'Everything in the setup file is already here');
    } catch (err) {
      toast(err instanceof SyntaxError ? 'That file could not be read.' : err.message);
    }
  });

  main.querySelector('#btn-reset').addEventListener('click', () => {
    if (!confirm('Erase all data in this app on this device? This cannot be undone.')) return;
    store.reset();
    toast('All data erased');
  });
}

function sourceDialog(store, src, { onSaved } = {}) {
  const s = store.state;
  const used = src && [...s.transactions, ...s.imports].some((t) => t.source === src.id || t.splits?.some((x) => x.source === src.id));
  openDialog({
    title: src ? 'Edit income source' : 'New income source',
    extraButtons: src && !used && s.incomeSources.length > 1 ? '<button type="button" class="btn danger" data-delete>Delete</button>' : '',
    body: `<label class="field">Name<input name="name" required maxlength="40" value="${escapeHtml(src?.name || '')}"></label>
      ${used ? '<p class="muted small">This source has income recorded, so it can be renamed but not deleted.</p>' : ''}`,
    onOpen(form, close) {
      form.querySelector('[data-delete]')?.addEventListener('click', () => {
        close();
        store.update((st) => { st.incomeSources = st.incomeSources.filter((x) => x.id !== src.id); });
      });
    },
    onSubmit(form) {
      const name = form.elements.name.value.trim();
      if (!name) return 'Enter a name.';
      if (s.incomeSources.some((x) => x.id !== src?.id && x.name.toLowerCase() === name.toLowerCase())) return 'That source already exists.';
      const id = src?.id || uid();
      if (src) store.patch('incomeSources', src.id, { name });
      else store.add('incomeSources', { id, name });
      onSaved?.(id);
      return undefined;
    },
  });
}

function ruleDialog(store, rule) {
  const cats = store.state.categories.filter((c) => !c.archived && c.auto !== 'savings');
  openDialog({
    title: rule ? 'Edit rule' : 'Add rule',
    body: `
      <label class="field">Store name<input name="match" maxlength="40" value="${escapeHtml(rule?.match || '')}" placeholder="Shell"></label>
      <label class="field">File under<select name="category">${cats.map((c) => `<option value="${c.id}" ${c.id === rule?.category ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}</select></label>
      <p class="muted small">Any imported transaction with this name in its description goes in this category.</p>`,
    onSubmit(form) {
      const match = form.elements.match.value.trim().toLowerCase();
      if (!match) return 'Enter a store name.';
      const category = form.elements.category.value;
      store.update((st) => {
        st.categoryRules = (st.categoryRules || []).filter((r) => r.id !== rule?.id && r.match !== match);
        st.categoryRules.push({ id: rule?.id || uid(), match, category, createdAt: rule?.createdAt || new Date().toISOString() });
      });
      toast('Rule saved');
      return undefined;
    },
  });
}

// Lets other pages add an income source on the spot (Review, Add transaction).
registerFixer('source', sourceDialog);
registerFixer('rule', ruleDialog);
