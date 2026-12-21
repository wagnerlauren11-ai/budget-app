// Bank files: every statement you imported, with View, Rescan and Delete.
// (Money › Activity › Bank files, and a link on the Review page.)
import { openDialog } from './dialog.js';
import { escapeHtml, toast } from './utils.js';
import { shortDate } from './dates.js';
import { getFile, deleteFile } from './filestore.js';
import { rescanFile, keepFile } from './csvimport.js';

const KIND = { pdf: 'PDF statement', csv: 'CSV file', image: 'Photo' };
const when = (iso) => shortDate(iso);

function counts(s, id) {
  return {
    waiting: s.imports.filter((t) => t.fileId === id).length,
    uploaded: s.transactions.filter((t) => t.fileId === id).length,
  };
}

// Dates are kept as YYYY-MM-DD; shown as 12/1/26.
const short = (key) => shortDate(key);

// The newest transaction date in an imported file (waiting in Review or already uploaded).
function lastDate(s, fileId) {
  const dates = [...s.imports, ...s.transactions].filter((t) => t.fileId === fileId).map((t) => t.date).filter(Boolean).sort();
  return dates.length ? dates[dates.length - 1] : null;
}

// The last statement imported into an account, and the date of the last transaction in it.
function lastForAccount(s, accountId) {
  const file = s.bankFiles.filter((f) => f.role !== 'ref' && f.accountId === accountId).sort((a, b) => b.importedAt.localeCompare(a.importedAt))[0];
  return file ? { file, date: lastDate(s, file.id) } : null;
}

const refUses = (s, id) => [...s.imports, ...s.transactions].filter((t) => t.refFileId === id).length;

export function openBankFiles(store) {
  const s = store.state;
  const files = [...s.bankFiles].sort((a, b) => b.importedAt.localeCompare(a.importedAt));
  const acct = (id) => s.accounts.find((a) => a.id === id)?.name || 'No account';
  // The most recent import across all accounts, e.g. "Checking: 12/1/26".
  const latest = files.filter((f) => f.role !== 'ref' && f.accountId).map((f) => ({ f, date: lastDate(s, f.id) })).find((x) => x.date);
  const lastLine = latest ? `<p><strong>${escapeHtml(acct(latest.f.accountId))}: ${short(latest.date)}</strong> <span class="muted small">last transaction added</span></p>` : '';
  const historyBtn = '<p><button type="button" class="btn secondary" data-history>Last transaction history</button></p>';
  openDialog({
    title: 'Bank files',
    submitLabel: 'Done',
    cancelLabel: null,
    body: !files.length
      ? `${historyBtn}<p class="muted">No bank files yet. Use Import bank file to add a statement (PDF, CSV or photo).</p>`
      : `
      ${lastLine}${historyBtn}
      <p class="muted small">Statements you imported, kept on this device only. Rescan reads a file again: its transactions are removed and come back into Review.</p>
      <div class="file-list">
        ${files.map((f) => {
          const c = counts(s, f.id);
          return `
          <div class="file-row">
            <span>
              <strong>${escapeHtml(f.name)}</strong>
              <span class="muted small block">${f.kind ? `${KIND[f.kind]} · ` : ''}${f.role === 'ref' ? '' : `${escapeHtml(acct(f.accountId))} · `}imported ${when(f.importedAt)}</span>
              <span class="muted small block">${f.role === 'ref' ? `Descriptions only · used for ${refUses(s, f.id)} transaction${refUses(s, f.id) === 1 ? '' : 's'}` : `${c.waiting ? `${c.waiting} waiting in Review` : ''}${c.waiting && c.uploaded ? ' · ' : ''}${c.uploaded ? `${c.uploaded} uploaded` : ''}${!c.waiting && !c.uploaded ? 'No transactions' : ''}`}</span>
              ${f.saved ? '' : '<span class="chip warn">File not saved on this device</span>'}
            </span>
            <span class="btn-row">
              ${f.saved
                ? `<button type="button" class="btn secondary" data-view="${f.id}">View</button>
                   ${f.role === 'ref' ? '' : `<button type="button" class="btn secondary" data-rescan="${f.id}">Rescan</button>`}`
                : `<label class="btn secondary">Attach file<input type="file" hidden data-attach="${f.id}" accept=".pdf,application/pdf,.csv,text/csv,text/plain,image/*"></label>`}
              <button type="button" class="btn danger" data-del="${f.id}">Delete</button>
            </span>
          </div>`;
        }).join('')}
      </div>`,
    onOpen(form, close) {
      form.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.history !== undefined) { close(); openHistory(store); }
        else if (b.dataset.view) { close(); viewFile(store, b.dataset.view); }
        else if (b.dataset.rescan) { close(); askRescan(store, b.dataset.rescan); }
        else if (b.dataset.del) { close(); askDelete(store, b.dataset.del); }
      });
      form.addEventListener('change', async (e) => {
        const id = e.target.dataset.attach;
        const file = e.target.files?.[0];
        if (!id || !file) return;
        close();
        if (await keepFile(store, id, file)) {
          toast('File attached. You can rescan it now.');
          openBankFiles(store);
        } else toast('That file could not be saved on this device.');
      });
    },
    onSubmit: () => undefined,
  });
}

// Every account with the last file imported into it and that file's last transaction date.
function openHistory(store) {
  const s = store.state;
  const accounts = s.accounts.filter((a) => !a.archived).sort((a, b) => a.name.localeCompare(b.name));
  openDialog({
    title: 'Last transaction history',
    submitLabel: 'Back',
    cancelLabel: null,
    body: !accounts.length ? '<p class="muted">No accounts yet.</p>' : `
      <div class="file-list">
        ${accounts.map((a) => {
          const last = lastForAccount(s, a.id);
          return `
          <div class="file-row">
            <span>
              <strong>${escapeHtml(a.name)}: ${last?.date ? short(last.date) : 'none yet'}</strong>
              <span class="muted small block">${last ? `${escapeHtml(last.file.name)} · imported ${when(last.file.importedAt)}${last.date ? '' : ' · no transactions in it'}` : 'No file uploaded for this account yet'}</span>
            </span>
          </div>`;
        }).join('')}
      </div>`,
    onSubmit: () => undefined,
    onClose: () => { setTimeout(() => openBankFiles(store), 0); },
  });
}

async function viewFile(store, id) {
  const rec = store.state.bankFiles.find((f) => f.id === id);
  const saved = await getFile(id).catch(() => null);
  if (!saved) {
    store.patch('bankFiles', id, { saved: false });
    toast('This file isn\'t on this device anymore. Attach it again.');
    openBankFiles(store);
    return;
  }
  const url = URL.createObjectURL(saved.blob);
  const kind = rec?.kind;
  const text = kind === 'csv' ? await saved.blob.text() : '';
  openDialog({
    title: rec?.name || 'Bank file',
    submitLabel: 'Back',
    cancelLabel: null,
    body: `
      <div class="file-view">
        ${kind === 'image' ? `<img src="${url}" alt="${escapeHtml(rec.name)}">`
          : kind === 'pdf' ? `<iframe src="${url}" title="${escapeHtml(rec.name)}"></iframe>`
          : `<pre>${escapeHtml(text.slice(0, 20000))}</pre>`}
      </div>
      <p><a class="btn-link" href="${url}" target="_blank" rel="noopener" download="${escapeHtml(saved.name || rec?.name || 'bank-file')}">Open or save the file</a></p>`,
    onSubmit: () => undefined,
    onClose: () => { setTimeout(() => URL.revokeObjectURL(url), 60000); openBankFiles(store); },
  });
}

function askRescan(store, id) {
  const rec = store.state.bankFiles.find((f) => f.id === id);
  const c = counts(store.state, id);
  const n = c.waiting + c.uploaded;
  openDialog({
    title: `Rescan ${rec.name}?`,
    submitLabel: 'Rescan',
    body: `
      <p class="muted">${n ? `The ${n} transaction${n === 1 ? '' : 's'} from this file ${n === 1 ? 'is' : 'are'} removed and the file is read again. ` : 'The file is read again. '}Everything from it goes back into Review${c.uploaded ? ', and stops counting in your budgets until you upload it again' : ''}.</p>
      <label class="check"><input type="radio" name="keep" value="1" checked> Keep the names, categories and splits I chose before</label>
      <label class="check"><input type="radio" name="keep" value="0"> Start fresh: suggest the categories I picked before, and I'll confirm each one</label>`,
    onSubmit(form) {
      const keep = form.elements.keep.value === '1';
      toast('Rescanning…');
      rescanFile(store, id, keep).then((count) => {
        toast(`Read ${count} transaction${count === 1 ? '' : 's'} from the file. Review them now.`);
        location.hash = '#/money/review';
      }).catch((err) => toast(err.message || 'The file could not be read.'));
      return undefined;
    },
  });
}

function askDelete(store, id) {
  const rec = store.state.bankFiles.find((f) => f.id === id);
  const c = counts(store.state, id);
  const n = c.waiting + c.uploaded;
  openDialog({
    title: `Delete ${rec.name}?`,
    submitLabel: 'Delete',
    body: `
      <p class="muted">The file is removed from this device.</p>
      ${n ? `<label class="check"><input type="checkbox" name="txs" checked> Also delete the ${n} transaction${n === 1 ? '' : 's'} from this file${c.uploaded ? ` (${c.uploaded} already uploaded)` : ''}</label>` : ''}`,
    onSubmit(form) {
      const txs = form.elements.txs?.checked;
      store.update((d) => {
        d.bankFiles = d.bankFiles.filter((f) => f.id !== id);
        if (txs) {
          d.transactions = d.transactions.filter((t) => t.fileId !== id);
          d.imports = d.imports.filter((t) => t.fileId !== id);
        } else {
          for (const t of d.transactions) if (t.fileId === id) delete t.fileId;
          // Waiting ones are kept and still need uploading.
          for (const t of d.imports) if (t.fileId === id) delete t.fileId;
        }
      });
      deleteFile(id).catch(() => {});
      toast(txs && n ? `Deleted the file and ${n} transaction${n === 1 ? '' : 's'}` : 'File deleted');
      return undefined;
    },
  });
}
