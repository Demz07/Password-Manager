import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePasswordImport, MAX_IMPORT_BYTES } from '../password-import.js';

test('imports one JSON object or a list with fresh local IDs and canonical fields', () => {
  const record = { site: ' Example ', password: ' keep whitespace ', username: ' me ', url: 'example.com', id: 'ignored', createdAt: -1 };
  const [entry] = parsePasswordImport(JSON.stringify(record), 'json');
  assert.equal(entry.site, 'Example');
  assert.equal(entry.username, 'me');
  assert.equal(entry.password, record.password);
  assert.equal(entry.url, 'https://example.com/');
  assert.notEqual(entry.id, record.id);
  const entries = parsePasswordImport(JSON.stringify([record, record]), 'json');
  assert.equal(entries.length, 2);
  assert.notEqual(entries[0].id, entries[1].id);
});

test('strict CSV preserves quoted commas, newlines, escaped quotes and browser headers', () => {
  const text = '\uFEFFname,url,username,password,note\r\n"Example, Inc",https://example.com,me,"a,""b\nc",ignored\r\n';
  const [entry] = parsePasswordImport(text, 'csv');
  assert.equal(entry.site, 'Example, Inc');
  assert.equal(entry.password, 'a,"b\nc');
  assert.equal(entry.notes, 'ignored');
  assert.equal(parsePasswordImport('site,password,notes\nOne,pass,"two\nlines"', 'csv')[0].notes, 'two\nlines');
});

test('single password and newline lists preserve password spaces and use temporary names', () => {
  assert.equal(parsePasswordImport(' single password ', 'list')[0].password, ' single password ');
  const entries = parsePasswordImport('first\r\n\r\nsecond\n', 'list');
  assert.deepEqual(entries.map(e => e.site), ['Imported password 1', 'Imported password 2']);
});

test('malformed rows, missing fields, hostile URLs and nested JSON reject without echoing secrets', () => {
  for (const [text, format] of [
    ['site,password\nOne,"secret', 'csv'], ['site,password\nOne,"secret"bad', 'csv'],
    ['site,password\nOne,secret,extra', 'csv'], ['site,site,password\nOne,One,secret', 'csv'],
    ['username,password\nme,secret', 'csv'], ['{', 'json'], ['null', 'json'], ['[[{}]]', 'json'],
    [JSON.stringify({ site: 'One', password: 'secret', url: 'javascript:alert(1)' }), 'json'],
    [JSON.stringify({ site: 'One', password: 'secret', url: 'https://me:secret@example.com' }), 'json'],
    [JSON.stringify({ site: 'One', password: 123 }), 'json'], ['[]', 'json'], ['', 'list'],
  ]) {
    assert.throws(() => parsePasswordImport(text, format), error => !error.message.includes('secret'));
  }
});

test('all-or-nothing validation bounds bytes, entry counts and individual fields', () => {
  assert.throws(() => parsePasswordImport('x'.repeat(MAX_IMPORT_BYTES + 1), 'list'));
  assert.throws(() => parsePasswordImport('é'.repeat(MAX_IMPORT_BYTES / 2 + 1), 'list'));
  assert.throws(() => parsePasswordImport('x\n'.repeat(2001), 'list'));
  assert.throws(() => parsePasswordImport(JSON.stringify(Array(2001).fill({ site: 'A', password: 'x' })), 'json'));
  assert.throws(() => parsePasswordImport(JSON.stringify([{ site: 'A', password: 'x' }, { site: '', password: 'y' }]), 'json'));
  assert.throws(() => parsePasswordImport(JSON.stringify({ site: 'A', password: 'x'.repeat(2001) }), 'json'));
  const entry = parsePasswordImport('{"site":"A","password":"x","__proto__":{"polluted":true}}', 'json')[0];
  assert.equal({}.polluted, undefined);
  assert.equal(Object.hasOwn(entry, '__proto__'), false);
});
