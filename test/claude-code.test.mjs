import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { summarize } from '../skills/ai-year-in-review/scripts/stats.mjs';
import * as source from '../skills/ai-year-in-review/scripts/sources/claude-code.mjs';

const fakeHome = () => {
  const home = mkdtempSync(join(tmpdir(), 'cc-'));
  mkdirSync(join(home, '.claude', 'projects', 'p1'), { recursive: true });
  return { home, dir: join(home, '.claude') };
};
const collect = async home => {
  const warnings = [];
  const events = [];
  for await (const e of source.read({ year: 2026, home, env: {}, warn: m => warnings.push(m) })) events.push(e);
  return { events, warnings };
};
const jsonl = rows => rows.map(r => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';

test('missing directory yields nothing', async () => {
  const { events } = await collect(mkdtempSync(join(tmpdir(), 'cc-empty-')));
  assert.deepEqual(events, []);
});

test('history: prompts kept, trivial commands skipped, broken lines tolerated', async () => {
  const { home, dir } = fakeHome();
  const t = new Date(2026, 2, 3, 10).getTime();
  writeFileSync(join(dir, 'history.jsonl'), jsonl([
    { display: 'please fix this', timestamp: t, sessionId: 's1' },
    { display: '/exit', timestamp: t, sessionId: 's1' },
    '{not json',
    { display: '/review src', timestamp: t, sessionId: 's1' },
  ]));
  const { events } = await collect(home);
  assert.equal(events.length, 2);
  assert.equal(events[0].polite, true);
  assert.equal(events[1].command, '/review');
  assert.ok(!JSON.stringify(events).includes('src'));
});

const assistant = (id, ts, content, usage) => ({
  type: 'assistant', timestamp: ts,
  message: { id, model: 'claude-opus-5', usage, content },
});

test('duplicate message.id counts tokens once but merges tools and lines', async () => {
  const { home, dir } = fakeHome();
  const ts = new Date(2026, 4, 5, 9).toISOString();
  const usage = { input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 3, cache_read_input_tokens: 4 };
  writeFileSync(join(dir, 'projects', 'p1', 'a.jsonl'), jsonl([
    assistant('m1', ts, [{ type: 'tool_use', id: 't1', name: 'Edit', input: { old_string: 'a\n', new_string: 'a\nb\nc' } }], usage),
    assistant('m1', ts, [{ type: 'tool_use', id: 't2', name: 'Write', input: { content: 'x\ny\n' } }], usage),
    { ...assistant('m2', ts, [], usage), message: { id: 'm2', model: '<synthetic>', usage } },
  ]));
  const { events } = await collect(home);
  assert.equal(events.length, 1);
  assert.equal(events[0].tokens, 10);
  assert.deepEqual(events[0].tokenSplit, { input: 1, output: 2, cacheRead: 4, cacheWrite: 3 });
  assert.deepEqual(events[0].tools, ['Edit', 'Write']);
  assert.equal(events[0].linesAdded, 5);
  assert.equal(events[0].linesRemoved, 1);
});

test('stats-cache backfills only the tokens the transcripts lack, as usage events', async () => {
  const { home, dir } = fakeHome();
  const ts = new Date(2026, 4, 5, 9).toISOString();
  writeFileSync(join(dir, 'projects', 'p1', 'a.jsonl'), jsonl([
    assistant('m1', ts, [], { input_tokens: 1, output_tokens: 1 }),
  ]));
  writeFileSync(join(dir, 'stats-cache.json'), JSON.stringify({
    dailyModelTokens: [
      { date: '2026-05-05', tokensByModel: { 'claude-opus-5': 999, 'claude-sonnet-5': 3 } },
      { date: '2026-05-06', tokensByModel: { 'claude-opus-5': 500, 'claude-sonnet-5': 7 } },
      { date: '2026-05-07', tokensByModel: { 'claude-opus-5': 1 } },
    ],
  }));
  const { events } = await collect(home);
  const usage = events.filter(e => e.kind === 'usage');
  assert.equal(events.filter(e => e.kind === 'reply').length, 1);
  assert.deepEqual(usage.map(e => [new Date(e.time).getDate(), e.model, e.tokens]), [
    [5, 'claude-opus-5', 997], [5, 'claude-sonnet-5', 3],
    [6, 'claude-opus-5', 500], [6, 'claude-sonnet-5', 7],
    [7, 'claude-opus-5', 1],
  ]);
  assert.equal(new Date(usage[0].time).getHours(), 12);
});

test('backfill prorates the split from modelUsage ratios and sums to tokens', async () => {
  const { home, dir } = fakeHome();
  writeFileSync(join(dir, 'stats-cache.json'), JSON.stringify({
    dailyModelTokens: [{ date: '2026-05-05', tokensByModel: { 'claude-opus-5': 1000, 'claude-sonnet-5': 7 } }],
    modelUsage: { 'claude-opus-5': { inputTokens: 10, outputTokens: 20, cacheReadInputTokens: 960, cacheCreationInputTokens: 10 } },
  }));
  const { events } = await collect(home);
  const [opus, sonnet] = events.filter(e => e.kind === 'usage');
  assert.deepEqual(opus.tokenSplit, { input: 10, output: 20, cacheRead: 960, cacheWrite: 10 });
  assert.equal(Object.values(opus.tokenSplit).reduce((a, b) => a + b), opus.tokens);
  assert.equal(sonnet.tokenSplit, undefined);
});

test('prorated split sums to tokens when the ratio does not divide evenly', async () => {
  const { home, dir } = fakeHome();
  writeFileSync(join(dir, 'stats-cache.json'), JSON.stringify({
    dailyModelTokens: [{ date: '2026-05-05', tokensByModel: { 'claude-opus-5': 7 } }],
    modelUsage: { 'claude-opus-5': { inputTokens: 1, outputTokens: 1, cacheReadInputTokens: 1, cacheCreationInputTokens: 0 } },
  }));
  const { events } = await collect(home);
  const [usage] = events.filter(e => e.kind === 'usage');
  assert.equal(Object.values(usage.tokenSplit).reduce((a, b) => a + b), 7);
  assert.equal(usage.tokenSplit.cacheWrite, 0);
});

test('stats-cache never goes negative when transcripts exceed the cache', async () => {
  const { home, dir } = fakeHome();
  const ts = new Date(2026, 4, 5, 9).toISOString();
  writeFileSync(join(dir, 'projects', 'p1', 'a.jsonl'), jsonl([assistant('m1', ts, [], { input_tokens: 50 })]));
  writeFileSync(join(dir, 'stats-cache.json'), JSON.stringify({
    dailyModelTokens: [{ date: '2026-05-05', tokensByModel: { 'claude-opus-5': 10 } }],
  }));
  const { events } = await collect(home);
  assert.equal(events.filter(e => e.kind === 'usage').length, 0);
});

test('tool calls and lines are counted once when a message appears in several files', async () => {
  const { home, dir } = fakeHome();
  const ts = new Date(2026, 4, 5, 9).toISOString();
  const edit = { type: 'tool_use', id: 'tu1', name: 'Edit', input: { old_string: 'a', new_string: 'a\nb' } };
  const noId = { type: 'tool_use', name: 'Bash', input: {} };
  for (const f of ['a.jsonl', 'b.jsonl']) {
    writeFileSync(join(dir, 'projects', 'p1', f), jsonl([assistant('m1', ts, [edit, noId], { input_tokens: 1 })]));
  }
  const { events } = await collect(home);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].tools, ['Edit', 'Bash']);
  assert.equal(events[0].linesAdded, 2);
});

test('built-in commands are not prompts, user commands are', async () => {
  const { home, dir } = fakeHome();
  const t = new Date(2026, 2, 3, 10).getTime();
  const shown = ['/review', '/ship'];
  const hidden = ['/model', '/compact', '/usage', '/mcp', '/init', '/rewind', '/effort', '/tasks'];
  writeFileSync(join(dir, 'history.jsonl'), jsonl([...hidden, ...shown].map(display => ({ display, timestamp: t }))));
  const { events } = await collect(home);
  assert.deepEqual(events.filter(e => e.kind === 'prompt').map(e => e.command), shown);
  // Built-ins still feed the go-to command, except plumbing like /usage.
  assert.deepEqual(events.filter(e => e.kind === 'command').map(e => e.command),
    ['/model', '/compact', '/mcp', '/init', '/rewind', '/effort', '/tasks']);
});

test('go-to command counts built-ins: /rewind x3 beats custom x2, /exit never wins, prompts unaffected', async () => {
  const { home, dir } = fakeHome();
  const t = new Date(2026, 2, 3, 10).getTime();
  const rows = [...Array(5).fill('/exit'), ...Array(3).fill('/rewind'), ...Array(2).fill('/low-priority')];
  writeFileSync(join(dir, 'history.jsonl'), jsonl(rows.map(display => ({ display, timestamp: t }))));
  const { events } = await collect(home);
  const stats = await summarize(events, { year: 2026, now: new Date(2026, 11, 1).getTime(), sources: [{ id: source.id, label: source.label, surface: source.surface }] });
  assert.deepEqual(stats.fun.topCommand, { name: '/rewind', count: 3 });
  assert.equal(stats.totals.prompts, 2);
  assert.equal(stats.totals.activeDays, 1);
});

test('prompts carry word stats and a hashed project, never text or paths', async () => {
  const { home, dir } = fakeHome();
  const t = new Date(2026, 2, 3, 10).getTime();
  writeFileSync(join(dir, 'history.jsonl'), jsonl([
    { display: 'refactor the parser', timestamp: t, project: join(home, 'Projects', 'foo') },
  ]));
  const { events } = await collect(home);
  assert.equal(events[0].words, 3);
  assert.equal(events[0].oneWord, false);
  assert.deepEqual(events[0].terms, ['refactor', 'parser']);
  assert.match(events[0].project, /^[0-9a-f]{12}$/);
  assert.ok(!JSON.stringify(events).includes('Projects'));
});
