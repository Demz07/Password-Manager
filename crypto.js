// All cryptography is provided by the browser's Web Crypto implementation.
export const ITERATIONS = 600_000;
export const MAX_BACKUP_BYTES = 4 * 1024 * 1024;
const MAX_CIPHERTEXT_BYTES = 2 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function encode64(bytes) {
  let result = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(result);
}
export function decode64(value) {
  if (typeof value !== 'string' || value.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new Error('Invalid backup encoding.');
  }
  const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
  if (encode64(bytes) !== value) throw new Error('Invalid backup encoding.');
  return bytes;
}
export function randomBytes(length) {
  return crypto.getRandomValues(new Uint8Array(length));
}
export function validateEnvelope(value) {
  if (!value || value.v !== 1 || value.kdf?.name !== 'PBKDF2' || value.kdf.hash !== 'SHA-256' ||
      value.kdf.iterations !== ITERATIONS || value.cipher?.name !== 'AES-GCM' ||
      typeof value.cipher.data !== 'string' || value.cipher.data.length > Math.ceil(MAX_CIPHERTEXT_BYTES / 3) * 4 ||
      typeof value.kdf.salt !== 'string' || value.kdf.salt.length !== 24 ||
      typeof value.cipher.iv !== 'string' || value.cipher.iv.length !== 16) {
    throw new Error('Unsupported or damaged Vault backup.');
  }
  if (decode64(value.kdf.salt).length !== 16 || decode64(value.cipher.iv).length !== 12 ||
      decode64(value.cipher.data).length < 16) throw new Error('Invalid backup lengths.');
  // Return only supported fields; no plaintext metadata from imported files is kept.
  return {
    v: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: value.kdf.salt },
    cipher: { name: 'AES-GCM', iv: value.cipher.iv, data: value.cipher.data },
  };
}
export function parseEnvelope(text) {
  if (typeof text !== 'string' || text.length > MAX_BACKUP_BYTES) throw new Error('Backup is too large.');
  return validateEnvelope(JSON.parse(text));
}
export function validateData(value) {
  if (!value || !Array.isArray(value.entries) || value.entries.length > 2000 ||
      ![30, 60, 120, 300, 600].includes(value.settings?.autoLockSec) ||
      ![10, 30, 60].includes(value.settings?.clipboardSec) ||
      (value.settings.lockOnHide !== undefined && typeof value.settings.lockOnHide !== 'boolean')) throw new Error('Unsupported vault contents.');
  const ids = new Set();
  const entries = value.entries.map(entry => {
    if (!entry || typeof entry.id !== 'string' || !/^[\w-]{1,64}$/.test(entry.id) || ids.has(entry.id) ||
        typeof entry.favorite !== 'boolean' || !Number.isSafeInteger(entry.createdAt) ||
        !Number.isSafeInteger(entry.updatedAt) || entry.createdAt < 0 || entry.updatedAt < 0) {
      throw new Error('Invalid entry.');
    }
    ids.add(entry.id);
    for (const field of ['site', 'username', 'password', 'url', 'notes']) {
      if (typeof entry[field] !== 'string' || entry[field].length > (field === 'notes' ? 10000 : 2000)) {
        throw new Error('Invalid entry text.');
      }
    }
    if (!entry.site.trim() || !entry.password) throw new Error('Incomplete entry.');
    if (entry.url && !safeUrl(entry.url)) throw new Error('Unsafe entry URL.');
    return {
      id: entry.id, site: entry.site, username: entry.username, password: entry.password,
      url: entry.url, notes: entry.notes, favorite: entry.favorite,
      createdAt: entry.createdAt, updatedAt: entry.updatedAt,
    };
  });
  return { entries, settings: { autoLockSec: value.settings.autoLockSec, clipboardSec: value.settings.clipboardSec, lockOnHide: value.settings.lockOnHide ?? true } };
}
export function safeUrl(text) {
  try {
    const url = new URL(text);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
export async function createSession(password, salt = randomBytes(16)) {
  const bytes = encoder.encode(password);
  try {
    const base = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
    return { key, salt: encode64(salt) };
  } finally { bytes.fill(0); }
}
export async function seal(data, session) {
  const plaintext = encoder.encode(JSON.stringify(validateData(data)));
  if (plaintext.length > MAX_CIPHERTEXT_BYTES - 16) {
    plaintext.fill(0);
    throw new Error('Vault is too large. Export a backup and remove unused entries.');
  }
  const iv = randomBytes(12);
  try {
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, session.key, plaintext);
    return {
      v: 1,
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: session.salt },
      cipher: { name: 'AES-GCM', iv: encode64(iv), data: encode64(new Uint8Array(ciphertext)) },
    };
  } finally { plaintext.fill(0); }
}
export async function open(envelope, password) {
  const blob = validateEnvelope(envelope);
  const session = await createSession(password, decode64(blob.kdf.salt));
  const bytes = new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode64(blob.cipher.iv), tagLength: 128 }, session.key, decode64(blob.cipher.data),
  ));
  try { return { data: validateData(JSON.parse(decoder.decode(bytes))), session }; }
  finally { bytes.fill(0); }
}
// Rejection sampling avoids modulo bias in both character selection and shuffling.
export function randomInt(max) {
  if (!Number.isInteger(max) || max < 1 || max > 256) throw new Error('Invalid random range.');
  const limit = 256 - (256 % max);
  let byte;
  do { byte = randomBytes(1)[0]; } while (byte >= limit);
  return byte % max;
}
export function generate(length = 20, sets = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz', '0123456789', '!@#$%^&*()-_=+[]{}<>?']) {
  if (!Number.isInteger(length) || length < 8 || length > 64 || !sets.length || sets.some(s => !s.length)) {
    throw new Error('Select at least one character type.');
  }
  const pool = sets.join('');
  const chars = sets.map(set => set[randomInt(set.length)]);
  while (chars.length < length) chars.push(pool[randomInt(pool.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
