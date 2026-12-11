import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveImports, cleanup } from '../skills/ai-year-in-review/scripts/importer.mjs';

const hasZip = (() => { try { execFileSync('zip', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const claudeData = [{ uuid: 'u', chat_messages: [] }];

test('importer: folder path resolves to matching sources', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'im-'));
  writeFileSync(join(dir, 'conversations.json'), JSON.stringify(claudeData));
  const found = await resolveImports([dir], () => {});
  assert.deepEqual(found.map(f => [f.source.id, f.dir]), [['claude-ai', dir]]);
});

test('importer: unmatched or missing path warns', async () => {
  const warnings = [];
  const dir = mkdtempSync(join(tmpdir(), 'im-'));
  assert.deepEqual(await resolveImports([dir, join(dir, 'nope')], m => warnings.push(m)), []);
  assert.equal(warnings.length, 2);
});

test('importer: zip is extracted to a temp dir and cleaned up', { skip: !hasZip && 'zip not installed' }, async () => {
  const src = mkdtempSync(join(tmpdir(), 'im-'));
  writeFileSync(join(src, 'conversations.json'), JSON.stringify(claudeData));
  const zip = join(mkdtempSync(join(tmpdir(), 'imz-')), 'export.zip');
  execFileSync('zip', ['-qj', zip, join(src, 'conversations.json')]);
  const found = await resolveImports([zip], () => {});
  assert.equal(found.length, 1);
  assert.ok(existsSync(found[0].dir));
  cleanup();
  assert.ok(!existsSync(found[0].dir));
});

const importerUrl = new URL('../skills/ai-year-in-review/scripts/importer.mjs', import.meta.url).href;
const makeZip = () => {
  const src = mkdtempSync(join(tmpdir(), 'im-'));
  writeFileSync(join(src, 'conversations.json'), JSON.stringify(claudeData));
  const zip = join(mkdtempSync(join(tmpdir(), 'imz-')), 'export.zip');
  execFileSync('zip', ['-qj', zip, join(src, 'conversations.json')]);
  return zip;
};
/** Runs a child that unpacks a zip, prints the temp dir, then runs `after`. */
const runChild = (zip, after) =>
  spawn(process.execPath, ['--input-type=module', '-e', `
    import { resolveImports } from ${JSON.stringify(importerUrl)};
    const [f] = await resolveImports([${JSON.stringify(zip)}], () => {});
    console.log(f.dir);
    ${after}`], { stdio: ['ignore', 'pipe', 'inherit'] });

for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  test(`importer: temp dir is removed on ${signal}`, { skip: !hasZip && 'zip not installed' }, async () => {
    const child = runChild(makeZip(), 'setInterval(() => {}, 1000);');
    const dir = await new Promise(resolve => child.stdout.once('data', d => resolve(String(d).trim())));
    assert.ok(existsSync(dir));
    const exit = new Promise(resolve => child.on('close', (c) => resolve(c)));
    child.kill(signal);
    assert.equal(await exit, code);
    assert.ok(!existsSync(dir));
  });
}

test('importer: temp dir is removed when the process exits without calling cleanup', { skip: !hasZip && 'zip not installed' }, async () => {
  const child = runChild(makeZip(), '');
  let out = '';
  child.stdout.on('data', d => (out += d));
  await new Promise(resolve => child.on('close', resolve));
  assert.ok(out.trim() && !existsSync(out.trim()));
});
