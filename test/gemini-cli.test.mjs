import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { read, id } from '../skills/ai-year-in-review/scripts/sources/gemini-cli.mjs';

const run = async home => {
  const events = [], warnings = [];
  for await (const e of read({ year: 2026, home, env: {}, warn: m => warnings.push(m) })) events.push(e);
  return { events, warnings };
};
const fake = () => {
  const home = mkdtempSync(join(tmpdir(), 'gem-'));
  const chats = join(home, '.gemini', 'tmp', 'abc', 'chats');
  mkdirSync(chats, { recursive: true });
  return { home, chats };
};
const msgs = [
  { id: '1', timestamp: '2026-03-01T10:00:00Z', type: 'user', content: 'please explain' },
  { id: '2', timestamp: '2026-03-01T10:00:05Z', type: 'gemini', content: 'secret reply', model: 'gemini-3-pro',
    tokens: { input: 10, output: 5, cached: 4, thoughts: 3, tool: 2 }, toolCalls: [{ name: 'read_file' }] },
  { id: '3', timestamp: '2026-03-01T10:00:06Z', type: 'info', content: 'x' },
  { id: '4', timestamp: '2026-03-01T10:01:00Z', type: 'gemini', content: 'r', tokens: { total: 99 } },
];
const check = events => {
  assert.equal(events.length, 3);
  assert.deepEqual(events.map(e => e.kind), ['prompt', 'reply', 'reply']);
  assert.equal(events[0].polite, true);
  assert.equal(events[1].tokens, 20);
  assert.deepEqual(events[1].tokenSplit, { input: 8, output: 8, cacheRead: 4, cacheWrite: 0 });
  assert.ok(!('tokenSplit' in events[2]));
  assert.equal(events[1].model, 'gemini-3-pro');
  assert.deepEqual(events[1].tools, ['read_file']);
  assert.equal(events[2].tokens, 99);
  for (const e of events) {
    assert.equal(e.source, id);
    assert.ok(Number.isFinite(e.time));
    assert.ok(!('text' in e) && !('content' in e));
  }
};

test('absent tool yields nothing', async () => {
  const { events } = await run(mkdtempSync(join(tmpdir(), 'gem-')));
  assert.equal(events.length, 0);
});
test('legacy JSON session', async () => {
  const { home, chats } = fake();
  writeFileSync(join(chats, 'session-1.json'), JSON.stringify({ sessionId: 's', messages: msgs }));
  check((await run(home)).events);
});
test('JSONL session', async () => {
  const { home, chats } = fake();
  const lines = [{ sessionId: 's', startTime: '2026-03-01T10:00:00Z' }, ...msgs, { $set: { lastUpdated: 1 } }];
  writeFileSync(join(chats, 'session-2.jsonl'), lines.map(l => JSON.stringify(l)).join('\n'));
  check((await run(home)).events);
});
test('corrupt file warns without crashing', async () => {
  const { home, chats } = fake();
  writeFileSync(join(chats, 'session-3.json'), '{not json');
  const { events, warnings } = await run(home);
  assert.equal(events.length, 0);
  assert.ok(warnings.length >= 1);
});
