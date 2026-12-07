// Test-only Chromium from npm; no browser or test library ships in dist/.
import chromium, { inflate } from '@sparticuz/chromium';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
const require = createRequire(import.meta.url);

export async function browserOptions() {
  if (process.env.CHROME_PATH) return { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage'] };
  const bin = join(dirname(require.resolve('@sparticuz/chromium')), '../bin');
  await inflate(join(bin, 'al2023.tar.br'));
  return {
    executablePath: await chromium.executablePath(),
    // This DOM/CSS app needs no WebGL. Raster mode avoids costly SwiftShader
    // emulation of metallic gradients/3D transforms in headless Linux.
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-zygote', '--disable-gpu'],
    env: { ...process.env, LD_LIBRARY_PATH: `${join(tmpdir(), 'al2023/lib')}:${process.env.LD_LIBRARY_PATH || ''}` },
  };
}
