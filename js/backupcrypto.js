// Password-protected backups. AES-256-GCM, key from the password with PBKDF2 (250,000 rounds).
// Nothing about the password is stored anywhere; a forgotten password cannot be recovered.
const enc = new TextEncoder();
const dec = new TextDecoder();
const toB64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const ITER = 250000;

async function keyFor(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptBackup(text, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(password, salt, ITER);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text)));
  return JSON.stringify({ app: 'budget-app-encrypted', v: 1, iter: ITER, salt: toB64(salt), iv: toB64(iv), data: toB64(data) });
}

export function isEncryptedBackup(text) {
  try { return JSON.parse(text)?.app === 'budget-app-encrypted'; } catch { return false; }
}

export async function decryptBackup(text, password) {
  const o = JSON.parse(text);
  try {
    const key = await keyFor(password, fromB64(o.salt), o.iter || ITER);
    return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(o.iv) }, key, fromB64(o.data)));
  } catch {
    throw new Error('Wrong password, or the file is damaged.');
  }
}
