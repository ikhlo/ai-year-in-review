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
  assert.throws(() => loadExport(save({ ...good, version: 3 }), 2026), /version 3/);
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

test('v2 export has no terms and has topWords (top 50 only)', () => {
  const terms = Array.from({ length: 60 }, (_, i) => `w${String(i).padStart(2, '0')}`);
  const evs = [];
  terms.forEach((t, i) => { for (let k = 0; k < 60 - i; k++) evs.push({ source: 'codex', kind: 'prompt', time: T, terms: [t] }); });
  const doc = buildExport({ year: 2026, label: 'b', sources, events: evs });
  assert.equal(doc.version, 2);
  assert.ok(doc.events.every(e => !('terms' in e)));
  assert.equal(doc.topWords.length, 50);
  assert.deepEqual(doc.topWords[0], ['w00', 60]);
  assert.ok(!JSON.stringify(doc).includes('w59'));
});

test('v1 file still loads with empty topWords', () => {
  const v1 = { format: 'ai-year-in-review/events', version: 1, year: 2026, host: 'old', sources, events: events(2, 's') };
  const r = loadExport(save(v1), 2026);
  assert.equal(r.events.length, 2);
  assert.deepEqual(r.topWords, []);
});

test('round trip keeps project, words, tokenSplit; bad values dropped', () => {
  const split = { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 };
  const evs = [
    { source: 'codex', kind: 'prompt', time: T, words: 7, oneWord: false, project: 'abcdef012345', terms: ['x'] },
    { source: 'codex', kind: 'reply', time: T, tokenSplit: split },
    { source: 'codex', kind: 'usage', time: T, tokenSplit: { ...split, output: 'x' } },
  ];
  const doc = buildExport({ year: 2026, label: 'b', sources, events: evs });
  doc.topWords.push(['bad', -1], [5, 1], ['nan', NaN]);
  const r = loadExport(save(doc), 2026);
  assert.equal(r.events[0].project, 'abcdef012345');
  assert.equal(r.events[0].words, 7);
  assert.equal(r.events[0].oneWord, false);
  assert.deepEqual(r.events[1].tokenSplit, split);
  assert.equal(r.events[2].tokenSplit, undefined);
  assert.deepEqual(r.topWords, [['x', 1]]);
});

test('untrusted strings are capped and bad words dropped', () => {
  const doc = buildExport({ year: 2026, label: 'b', sources, events: [{ source: 'codex', kind: 'prompt', time: T, model: 'm'.repeat(200) }] });
  doc.host = 'h'.repeat(100);
  doc.sources[0].label = 'l'.repeat(100);
  doc.topWords = [['a'.repeat(31), 1], ['two words', 1], ['ok', 5e12], ...Array.from({ length: 60 }, (_, i) => [`w${i}`, 1])];
  const r = loadExport(save(doc), 2026);
  assert.equal(r.events[0].model.length, 64);
  assert.equal(r.host.length, 40);
  assert.equal(r.sources[0].label.length, 40);
  assert.equal(r.topWords.length, 50);
  assert.deepEqual(r.topWords[0], ['ok', 1e9]);
  assert.ok(!r.topWords.some(([w]) => w.includes(' ') || w.length > 30));
});

test('merged words are summed, and carried into a new export', async () => {
  const mk = n => loadExport(save({ ...buildExport({ year: 2026, label: 'b', sources, events: [] }), topWords: [['page', n]] }), 2026);
  const extra = [...mk(3).topWords, ...mk(4).topWords];
  const stats = await summarize([{ source: 'codex', kind: 'prompt', time: T, words: 2, terms: ['page'] }],
    { year: 2026, now: Date.UTC(2026, 11, 1), sources, extraWords: extra });
  assert.equal(stats.fun.topWord.count, 8);
  const doc = buildExport({ year: 2026, label: 'b', sources, events: [{ source: 'codex', kind: 'prompt', time: T, terms: ['page'] }], extraWords: extra });
  assert.deepEqual(doc.topWords, [['page', 8]]);
});

test('command events survive export and merge', () => {
  const doc = buildExport({ year: 2026, label: 'b', sources, events: [{ source: 'codex', kind: 'command', time: T, command: '/rewind' }] });
  assert.deepEqual(doc.events, [{ source: 'codex', kind: 'command', time: T, command: '/rewind' }]);
  const loaded = loadExport(save(doc), 2026);
  assert.equal(loaded.events[0].command, '/rewind');
});
