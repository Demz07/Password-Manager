import { safeUrl, validateData } from './crypto.js';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_ENTRIES = 2000;

// Small strict RFC-4180-style reader. Never split quoted passwords on commas/newlines.
function csvRows(text) {
  const rows = [];
  let row = [], field = '', quoted = false, closed = false;
  const endField = () => { if (row.length >= 100) throw new Error('CSV has too many columns.'); row.push(field); field = ''; closed = false; };
  const endRow = () => {
    endField();
    if (row.some(value => value !== '')) rows.push(row);
    row = [];
    if (rows.length > MAX_IMPORT_ENTRIES + 1) throw new Error('Import at most 2,000 entries at a time.');
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else field += char;
    } else if (char === ',') endField();
    else if (char === '\r' || char === '\n') { if (char === '\r' && text[i + 1] === '\n') i++; endRow(); }
    else if (closed) throw new Error('Invalid CSV: unexpected text after a quoted field.');
    else if (char === '"') { if (field) throw new Error('Invalid CSV quoting.'); quoted = true; }
    else field += char;
  }
  if (quoted) throw new Error('Invalid CSV: unclosed quoted field.');
  endRow();
  return rows;
}

export function parsePasswordImport(text, format) {
  if (typeof text !== 'string' || text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) throw new Error('Choose an import no larger than 2 MiB.');
  text = text.replace(/^\uFEFF/, '');
  let records;
  if (format === 'json') {
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new Error('Invalid JSON. Use one entry object or an array of entries.'); }
    records = Array.isArray(parsed) ? parsed : [parsed];
  } else if (format === 'csv') {
    const [header, ...rows] = csvRows(text);
    if (!header) throw new Error('The import is empty.');
    const names = header.map(name => name.trim().toLowerCase());
    // Common browser-export headers are accepted alongside Vault's field names.
    const fields = names.map(name => ({ name: 'site', title: 'site', note: 'notes', website: 'url', login_uri: 'url', login_username: 'username', login_password: 'password' })[name] || name);
    if (!fields.includes('site') || !fields.includes('password') || new Set(fields).size !== fields.length) throw new Error('CSV needs unique site (or name) and password headers; username, url and notes are optional.');
    records = rows.map((row, index) => {
      if (row.length !== fields.length) throw new Error(`CSV row ${index + 2} has the wrong number of columns.`);
      const record = Object.create(null);
      for (const field of ['site', 'username', 'password', 'url', 'notes']) {
        const column = fields.indexOf(field);
        if (column !== -1) record[field] = row[column];
      }
      return record;
    });
  } else if (format === 'list') {
    const lines = text.split(/\r\n|\n|\r/).filter(line => line !== '');
    if (lines.length > MAX_IMPORT_ENTRIES) throw new Error('Import at most 2,000 entries at a time.');
    records = lines.map((password, i) => ({ site: `Imported password ${i + 1}`, password }));
  } else throw new Error('Choose CSV, JSON or a password list.');
  if (!records.length) throw new Error('The import is empty.');
  if (records.length > MAX_IMPORT_ENTRIES) throw new Error('Import at most 2,000 entries at a time.');
  const now = Date.now();
  const entries = records.map((record, i) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error(`Entry ${i + 1} must be an object.`);
    const entry = { id: crypto.randomUUID(), createdAt: now, updatedAt: now, favorite: false };
    for (const key of ['site', 'username', 'password', 'url', 'notes']) {
      const value = Object.hasOwn(record, key) ? record[key] : '';
      if (typeof value !== 'string' || value.length > (key === 'notes' ? 10000 : 2000)) throw new Error(`Entry ${i + 1} has an invalid or oversized ${key} field.`);
      entry[key] = ['site', 'username', 'url'].includes(key) ? value.trim() : value;
    }
    if (!entry.site || !entry.password) throw new Error(`Entry ${i + 1} needs a site and password.`);
    if (entry.url) {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(entry.url)) entry.url = 'https://' + entry.url;
      entry.url = safeUrl(entry.url);
      if (!entry.url) throw new Error(`Entry ${i + 1} has an unsafe website URL.`);
    }
    return entry;
  });
  return validateData({ entries, settings: { autoLockSec: 120, clipboardSec: 30 } }).entries;
}
