import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, seal, open, parseEnvelope, validateData, generate, safeUrl, decode64, encode64, ITERATIONS } from '../crypto.js';

const password = 'random heron walnut orbit 47';
const sample = () => ({
  settings: { autoLockSec: 120, clipboardSec: 30, lockOnHide: true },
  entries: [{ id: 'test-login', site: '<img src=x onerror=alert(1)>', username: 'test@example.invalid', password: 'only-a-test-password-795!', notes: 'recovery note', url: 'https://example.invalid/', favorite: false, createdAt: 1, updatedAt: 1 }],
});

test('AES-GCM roundtrip and no plaintext fields in envelope', async () => {
  const session = await createSession(password);
  assert.equal(session.key.extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', session.key));
  const encrypted = await seal(sample(), session);
  assert.equal(encrypted.kdf.iterations, ITERATIONS);
  const raw = JSON.stringify(encrypted);
  for (const secret of [password, ...Object.values(sample().entries[0]).filter(v => typeof v === 'string')]) assert.ok(!raw.includes(secret));
  assert.deepEqual((await open(parseEnvelope(raw), password)).data, sample());
});
test('wrong password and tampered ciphertext reject without returning plaintext', async () => {
  const encrypted = await seal(sample(), await createSession(password));
  await assert.rejects(open(encrypted, 'not-the-right-master'));
  const bytes = decode64(encrypted.cipher.data);
  bytes[8] ^= 1;
  encrypted.cipher.data = encode64(bytes);
  await assert.rejects(open(encrypted, password));
});
test('fresh salt for each key and fresh nonce for every save', async () => {
  const first = await createSession(password);
  const second = await createSession(password);
  assert.notEqual(first.salt, second.salt);
  const a = await seal(sample(), first);
  const b = await seal(sample(), first);
  assert.notEqual(a.cipher.iv, b.cipher.iv);
  assert.notEqual(a.cipher.data, b.cipher.data);
});
test('rekey changes password without changing entries', async () => {
  const envelope = await seal(sample(), await createSession('a new random master phrase'));
  await assert.rejects(open(envelope, password));
  assert.deepEqual((await open(envelope, 'a new random master phrase')).data, sample());
});
test('malformed and hostile backups are rejected before expensive key derivation', async () => {
  const envelope = await seal(sample(), await createSession(password));
  for (const mutate of [
    b => { b.v = 2; }, b => { b.kdf.iterations = 2 ** 40; }, b => { b.kdf.iterations = 1; },
    b => { b.kdf.name = 'scrypt'; }, b => { b.cipher.name = 'CBC'; },
    b => { b.kdf.salt = 'bad'; }, b => { b.cipher.iv = 'a'.repeat(10000); }, b => { b.cipher.data = '===='; },
  ]) {
    const bad = structuredClone(envelope); mutate(bad);
    assert.throws(() => parseEnvelope(JSON.stringify(bad)));
  }
  assert.throws(() => parseEnvelope('null'));
  assert.throws(() => parseEnvelope('x'.repeat(4 * 1024 * 1024 + 1)));
});
test('decrypted schema rejects duplicate IDs, invalid settings, and executable links', () => {
  for (const mutate of [
    d => d.entries.push(d.entries[0]), d => { d.settings.autoLockSec = 0; },
    d => { d.entries[0].url = 'javascript:alert(1)'; }, d => { d.entries[0].password = 42; },
    d => { d.entries[0].notes = 'a'.repeat(10001); },
  ]) { const bad = sample(); mutate(bad); assert.throws(() => validateData(bad)); }
  assert.equal(safeUrl('https://example.invalid'), 'https://example.invalid/');
  for (const url of ['javascript:alert(1)', 'data:text/html,hello', 'https://user:password@example.invalid', 'file:///etc/passwd']) assert.equal(safeUrl(url), null);
});
test('secure generator obeys length and character choices', () => {
  const outputs = new Set();
  for (let i = 0; i < 500; i++) {
    const value = generate(24);
    assert.equal(value.length, 24);
    assert.match(value, /[A-Z]/); assert.match(value, /[a-z]/); assert.match(value, /[0-9]/); assert.match(value, /[^a-z0-9]/i);
    outputs.add(value);
  }
  assert.equal(outputs.size, 500);
  assert.match(generate(64, ['0123456789']), /^\d{64}$/);
  assert.throws(() => generate(20, []));
});


test('tab-switch policy defaults securely for older vaults and only accepts booleans', async () => {
  const legacy = sample();
  delete legacy.settings.lockOnHide;
  assert.equal(validateData(legacy).settings.lockOnHide, true);
  // Emulate an actual pre-preference encrypted backup (seal now normalizes it).
  const legacySession = await createSession(password);
  const legacyEnvelope = await seal(sample(), legacySession);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = new TextEncoder().encode(JSON.stringify(legacy));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, legacySession.key, bytes);
  bytes.fill(0);
  legacyEnvelope.cipher = { name: 'AES-GCM', iv: encode64(iv), data: encode64(new Uint8Array(cipher)) };
  assert.equal((await open(legacyEnvelope, password)).data.settings.lockOnHide, true);
  for (const invalid of [null, 'false', 0, 1, {}, []]) {
    const bad = sample(); bad.settings.lockOnHide = invalid;
    assert.throws(() => validateData(bad));
  }
  const optedOut = sample(); optedOut.settings.lockOnHide = false;
  const saved = await seal(optedOut, await createSession(password));
  assert.equal((await open(saved, password)).data.settings.lockOnHide, false);
});
