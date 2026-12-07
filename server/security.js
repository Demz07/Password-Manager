import { randomBytes, scrypt as derive, timingSafeEqual, createHmac, createHash, createCipheriv, createDecipheriv } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(derive);
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const randomToken = () => randomBytes(32).toString('base64url');
export const digest = value => createHash('sha256').update(value).digest('hex');
export function equal(a, b) {
  const left = Buffer.from(a); const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
export function keyFromEnv(value) {
  if (!/^[a-f0-9]{64}$/i.test(value || '')) throw new Error('VAULT_SERVER_KEY must be 32 random bytes encoded as 64 hex characters.');
  return Buffer.from(value, 'hex');
}
export async function passwordRecord(password, salt = randomBytes(16).toString('hex')) {
  const hash = await scrypt(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  return { salt, hash: hash.toString('hex') };
}
export function base32(bytes) {
  let bits = 0; let value = 0; let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { bits -= 5; output += alphabet[(value >>> bits) & 31]; }
  }
  if (bits) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}
function unbase32(secret) {
  if (!/^[A-Z2-7]{32}$/.test(secret)) throw new Error('Invalid TOTP secret.');
  let bits = 0; let value = 0; const output = [];
  for (const char of secret) {
    value = (value << 5) | alphabet.indexOf(char); bits += 5;
    if (bits >= 8) { bits -= 8; output.push((value >>> bits) & 255); }
  }
  return Buffer.from(output);
}
export function totp(secret, step) {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', unbase32(secret)).update(counter).digest();
  const offset = hash[19] & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
export function verifyTotp(secret, code, lastStep, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null;
  const step = Math.floor(now / 30000);
  // Prefer current counter, tolerate one time step of clock skew, reject reuse.
  for (const counter of [step, step - 1, step + 1]) {
    if (counter > lastStep && equal(totp(secret, counter), code)) return counter;
  }
  return null;
}
export function encryptSecret(secret, key) {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('vault-server-totp-v1'));
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}
export function decryptSecret(value, key) {
  const bytes = Buffer.from(value, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from('vault-server-totp-v1')); cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8');
}
export const csrf = (cookie, key) => createHmac('sha256', key).update(`vault-login-v1:${cookie}`).digest('base64url');
export const newSecret = () => base32(randomBytes(20));
export const recoveryCode = () => randomBytes(16).toString('hex').match(/.{4}/g).join('-');
export const normalizeRecovery = code => code.replace(/-/g, '').toLowerCase();
