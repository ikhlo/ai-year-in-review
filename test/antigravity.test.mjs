import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { read, id } from '../skills/ai-year-in-review/scripts/sources/antigravity.mjs';

const run = async home => {
  const events = [], warnings = [];
  for await (const e of read({ year: 2026, home, env: {}, warn: m => warnings.push(m) })) events.push(e);
  return { events, warnings };
};

test('absent tool yields nothing', async () => {
  assert.equal((await run(mkdtempSync(join(tmpdir(), 'ag-')))).events.length, 0);
});
test('one session event per .pb in both folders', async () => {
  const home = mkdtempSync(join(tmpdir(), 'ag-'));
  for (const dir of ['antigravity', 'antigravity-ide']) {
    const conv = join(home, '.gemini', dir, 'conversations');
    mkdirSync(conv, { recursive: true });
    writeFileSync(join(conv, `${dir}.pb`), Buffer.from([1, 2, 3]));
    writeFileSync(join(conv, 'ignore.txt'), 'x');
  }
  const { events } = await run(home);
  assert.equal(events.length, 2);
  for (const e of events) {
    assert.equal(e.kind, 'session');
    assert.equal(e.source, id);
    assert.ok(Number.isFinite(e.time) && e.time > 0);
    assert.ok(!('text' in e) && !('content' in e));
  }
});
test('unreadable entry does not crash', async () => {
  const home = mkdtempSync(join(tmpdir(), 'ag-'));
  const conv = join(home, '.gemini', 'antigravity', 'conversations');
  mkdirSync(join(conv, 'dir.pb'), { recursive: true }); // a directory named *.pb
  utimesSync(conv, new Date(), new Date());
  const { events } = await run(home);
  assert.ok(events.length <= 1);
});
