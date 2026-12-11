import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildExport, loadExport } from '../skills/ai-year-in-review/scripts/exchange.mjs';
import { summarize } from '../skills/ai-year-in-review/scripts/stats.mjs';

const T = new Date(2026, 2, 1, 10).getTime();
const sources = [{ id: 'codex', label: 'Codex', surface: 'cli' }, { id: 'unused', label: 'Unused', surface: 'cli' }];
const events = (n, session) => Array.from({ length: n }, (_, i) => ({
  source: 'codex', kind: 'prompt', time: T + i * 1000, session, model: 'gpt-5', polite: true, text: 'SECRET', cwd: '/Users/me/proj',
}));
const tmp = () => mkdtempSync(join(tmpdir(), 'ex-'));
const save = (doc, name = 'x.json') => {
  const f = join(tmp(), name);
  writeFileSync(f, JSON.stringify(doc));
  return f;
};

test('export keeps only known fields and hides session ids', () => {
  const doc = buildExport({ year: 2026, label: 'b', sources, events: events(2, '/Users/me/proj/s.jsonl') });
  const text = JSON.stringify(doc);
  assert.ok(!/SECRET|\/Users|proj/.test(text));
  assert.deepEqual(doc.sources.map(s => s.id), ['codex']);
  assert.match(doc.events[0].session, /^[0-9a-f]{12}$/);
  assert.equal(doc.events[0].session, doc.events[1].session);
});

test('round trip, and two machines of one source are summed', async () => {
  const a = events(3, 'same');
  const fileB = save(buildExport({ year: 2026, label: 'b', sources, events: events(2, 'same') }));
  const b = loadExport(fileB, 2026);
  assert.equal(b.host, 'b');
  const stats = await summarize([...a, ...b.events], { year: 2026, now: Date.UTC(2026, 11, 1), sources: b.sources });
  assert.equal(stats.totals.assistants, 1);
  assert.equal(stats.sources[0].prompts, 5);
  assert.equal(stats.sources[0].sessions, 2); // same raw id on two machines stays two sessions
});

test('bad files are rejected with a clear message', () => {
  const good = buildExport({ year: 2026, label: 'b', sources, events: events(1) });
  assert.throws(() => loadExport(save({ ...good, format: 'nope' }), 2026), /not an ai-year-in-review export/);
  assert.throws(() => loadExport(save({ ...good, version: 2 }), 2026), /version 2/);
  assert.throws(() => loadExport(save(good), 2025), /is for 2026/);
  assert.throws(() => loadExport(save({ ...good, events: 'x' }), 2026), /damaged/);
  const junk = join(tmp(), 'j.json');
  writeFileSync(junk, '{nope');
  assert.throws(() => loadExport(junk, 2026), /Cannot read/);
});

test('CLI: --export writes a file without a browser, and refuses to overwrite', () => {
  const home = tmp();
  const dir = join(home, '.codex', 'sessions', '2026', '03', '01');
  mkdirSync(dir, { recursive: true });
  const line = (type, payload) => JSON.stringify({ timestamp: new Date(T).toISOString(), type, payload });
  writeFileSync(join(dir, 'rollout-1.jsonl'), [
    line('session_meta', { id: 'abc', cwd: '/Users/me/secretproj' }),
    line('event_msg', { type: 'user_message', message: 'hello' }),
  ].join('\n'));
  const out = join(tmp(), 'me.json');
  const script = new URL('../skills/ai-year-in-review/scripts/review.mjs', import.meta.url).pathname;
  const env = { ...process.env, HOME: home, PATH: '/nonexistent' };
  const args = [script, '--year', '2026', '--only', 'codex', '--export', out, '--label', 'test'];
  const r = spawnSync(process.execPath, args, { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(doc.host, 'test');
  assert.ok(!/secretproj|\/Users/.test(JSON.stringify(doc)));
  assert.notEqual(spawnSync(process.execPath, args, { env, encoding: 'utf8' }).status, 0);
});
