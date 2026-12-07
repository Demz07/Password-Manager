import { mkdir, cp, copyFile, rm } from 'node:fs/promises';

// Only public, static application files may enter the Pages artifact.
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
for (const name of ['index.html', 'styles.css', 'app.js', 'intro.js', 'password-import.js', 'crypto.js', 'gateway-client.js', '.nojekyll']) {
  await copyFile(name, `dist/${name}`);
}
await cp('assets', 'dist/assets', { recursive: true });
console.log('Built static GitHub Pages site in dist/');
