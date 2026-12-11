import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { summarize } from '../skills/ai-year-in-review/scripts/stats.mjs';
import { read, id, label, surface } from '../skills/ai-year-in-review/scripts/sources/antigravity.mjs';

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
test('CLI: prompts from history.jsonl, one session per .db, slash commands counted as commands, not prompts', async () => {
  const home = mkdtempSync(join(tmpdir(), 'ag-'));
  const cli = join(home, '.gemini', 'antigravity-cli');
  mkdirSync(join(cli, 'conversations'), { recursive: true });
  const t = new Date(2026, 5, 1, 12).getTime();
  writeFileSync(join(cli, 'history.jsonl'), [
    { display: 'please help', timestamp: t, workspace: '/secret/path', conversationId: 'abc' },
    { display: '/model', timestamp: t, type: 'slash_command', workspace: '/secret/path' },
  ].map(r => JSON.stringify(r)).join('\n') + '\n');
  writeFileSync(join(cli, 'conversations', 'abc.db'), Buffer.from([1]));
  const { events } = await run(home);
  const prompts = events.filter(e => e.kind === 'prompt');
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].polite, true);
  assert.deepEqual(events.filter(e => e.kind === 'session').map(e => e.session), ['abc']);
  assert.ok(!JSON.stringify(events).includes('secret') && !JSON.stringify(events).includes('please'));
  const stats = await summarize(events, { year: 2026, now: new Date(2026, 11, 1).getTime(), sources: [{ id, label, surface }] });
  assert.equal(stats.sources[0].sessions, 1);
  assert.deepEqual(events.filter(e => e.kind === 'command').map(e => e.command), ['/model']);
  assert.deepEqual(stats.fun.topCommand, { name: '/model', count: 1 });
  assert.equal(stats.totals.prompts, 1);
});

test('history prompts carry words and a hashed project, never raw text or path', async () => {
  const home = mkdtempSync(join(tmpdir(), 'ag-'));
  const cli = join(home, '.gemini', 'antigravity-cli');
  mkdirSync(cli, { recursive: true });
  writeFileSync(join(cli, 'history.jsonl'), JSON.stringify({ display: 'refactor banana parser', timestamp: 1772000000000, conversationId: 'c1', workspace: join(home, 'secretproj') }) + '\n');
  const { events } = await run(home);
  assert.deepEqual(events[0].terms, ['refactor', 'banana', 'parser']);
  assert.match(events[0].project, /^[0-9a-f]{12}$/);
  assert.ok(!JSON.stringify(events).includes('secretproj'));
});
