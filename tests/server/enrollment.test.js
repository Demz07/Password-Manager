import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
test('private terminal enrollment confirms TOTP, hides passwords and refuses accidental overwrite', { timeout: 30000 }, () => {
  execFileSync('python3', ['tests/server/enrollment.py'], { stdio: 'pipe' });
});
