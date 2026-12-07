import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import lighthouse from 'lighthouse';
import { browserOptions } from './browser.js';

const options = await browserOptions();
const port = 9222;
const browser = await chromium.launch({ ...options, args: [...options.args, `--remote-debugging-port=${port}`] });
try {
  const result = await lighthouse(process.env.AUDIT_URL || 'http://localhost:3000/Password-Manager/', {
    port, onlyCategories: ['best-practices'], output: 'json', logLevel: 'error',
  });
  await mkdir('.arena/review', { recursive: true });
  await writeFile('.arena/review/lighthouse.json', result.report);
  console.log(`Lighthouse Best Practices: ${result.lhr.categories['best-practices'].score * 100}`);
  for (const audit of Object.values(result.lhr.audits)) {
    if (audit.score !== null && audit.score < 1) console.log(`${audit.id}: ${audit.title}\n${JSON.stringify(audit.details || {})}`);
  }
} finally { await browser.close(); }
