// Bank files you imported (PDF, CSV or photo), kept on this device in IndexedDB so they can
// be viewed or read again later. They are never uploaded anywhere and aren't in backup files.
const DB = 'budget-app-files';
const STORE = 'files';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

// file: a File or Blob. Saved as { name, type, blob }.
export const saveFile = (id, file) => run('readwrite', (s) => s.put({ name: file.name || '', type: file.type || '', blob: file }, id));
export const getFile = (id) => run('readonly', (s) => s.get(id)).then((x) => x || null);
export const deleteFile = (id) => run('readwrite', (s) => s.delete(id));
