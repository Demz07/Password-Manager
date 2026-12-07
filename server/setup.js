import { serverKey } from './config.js';
// Run only through a private operator terminal; never a public enrollment URL.
import { createInterface } from 'node:readline/promises';
import { emitKeypressEvents } from 'node:readline';
import { openStore, transaction } from './store.js';
import { passwordRecord, newSecret, encryptSecret, recoveryCode, normalizeRecovery, digest, verifyTotp } from './security.js';
async function hidden(prompt) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('Use an interactive private terminal (passwords must not be shell arguments).');
  emitKeypressEvents(process.stdin); process.stdin.setRawMode(true); process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = () => { process.stdin.removeListener('keypress', handler); process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write('\n'); };
    const handler = (text, key) => {
      if (key?.ctrl && key.name === 'c') { finish(); reject(new Error('Cancelled.')); }
      else if (key?.name === 'return' || key?.name === 'enter') { finish(); resolve(value); }
      else if (key?.name === 'backspace') value = value.slice(0, -1);
      else if (text && !key?.ctrl && !/[\x00-\x1f\x7f]/.test(text) && value.length < 1024) value += text;
    };
    process.stdin.on('keypress', handler);
    process.stdout.write(prompt);
  });
}
let db;
try {
  const key = serverKey();
  db = openStore(process.env.VAULT_DB);
  const exists = db.prepare('SELECT id FROM owner').get();
  if (exists && !process.argv.includes('--reset-owner')) throw new Error('Owner already enrolled. To rotate credentials, stop the service and explicitly use --reset-owner.');
  console.log('Server sign-in password is separate from the browser vault master password.');
  const password = await hidden('New server sign-in password (20+ characters): ');
  if (password.length < 20 || password.length > 256) throw new Error('Use 20–256 characters.');
  if (password !== await hidden('Confirm password: ')) throw new Error('Passwords do not match.');
  const record = await passwordRecord(password);
  const secret = newSecret();
  console.log('In your authenticator, add a time-based account named Vault (6 digits, SHA1, 30 seconds).');
  console.log(`Manual setup key: ${secret}`);
  console.log('This key is sensitive. Do not paste it into websites, screenshots, logs or support messages.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const code = await rl.question('Enter a current authenticator code to confirm enrollment: '); rl.close();
  const step = verifyTotp(secret, code.trim(), -1);
  if (step === null) throw new Error('Invalid code. Enrollment was not saved. Check your clock.');
  const codes = Array.from({ length: 10 }, recoveryCode);
  transaction(db, () => {
    db.exec('DELETE FROM sessions; DELETE FROM recovery; DELETE FROM owner; UPDATE attempts SET count=0,reset=0;');
    db.prepare('INSERT INTO owner VALUES (1,?,?,?,?)').run(record.salt, record.hash, encryptSecret(secret, key), step);
    for (const value of codes) db.prepare('INSERT INTO recovery VALUES (?)').run(digest(normalizeRecovery(value)));
  });
  console.log('Enrollment saved. Save these single-use recovery codes OFFLINE; they are shown only once:');
  console.log(codes.join('\n'));
  console.log('Wait for the next authenticator code before first login. Credential rotation revokes all server sessions.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { db?.close(); }
