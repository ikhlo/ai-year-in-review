import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { read, id } from '../skills/ai-year-in-review/scripts/sources/copilot-cli.mjs';

const run = async (home, env = {}) => {
  const events = [], warnings = [];
  for await (const e of read({ year: 2026, home, env, warn: m => warnings.push(m) })) events.push(e);
  return { events, warnings };
};
const lines = [
  { type: 'session.start', data: { sessionId: 's1' }, timestamp: '2026-03-01T10:00:00Z' },
  { type: 'session.model_change', data: { newModel: 'gpt-5' }, timestamp: '2026-03-01T10:00:00Z' },
  { type: 'user.message', data: { content: '/help thanks secret' }, timestamp: '2026-03-01T10:00:01Z' },
  { type: 'assistant.message', data: { content: 'secret reply', outputTokens: 42, toolRequests: [{ name: 'bash' }, { name: 'view' }] }, timestamp: '2026-03-01T10:00:05Z' },
  { type: 'tool.execution_start', data: { toolName: 'bash' }, timestamp: '2026-03-01T10:00:06Z' },
];
const check = events => {
  assert.deepEqual(events.map(e => e.kind), ['prompt', 'reply']);
  assert.equal(events[0].polite, true);
  assert.equal(events[0].command, '/help');
  assert.equal(events[1].model, 'gpt-5');
  assert.equal(events[1].tokens, 42);
  assert.deepEqual(events[1].tools, ['bash', 'view']);
  for (const e of events) {
    assert.equal(e.source, id);
    if (e.kind === 'prompt') assert.deepEqual(e.terms, ['secret']);
    assert.ok(!JSON.stringify(e, (k, v) => (k === 'terms' ? undefined : v)).includes('secret'));
  }
};

test('absent tool yields nothing', async () => {
  assert.equal((await run(mkdtempSync(join(tmpdir(), 'cp-')))).events.length, 0);
});
test('session folder events.jsonl, with a broken line', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cp-'));
  mkdirSync(join(home, '.copilot', 'session-state', 'abc'), { recursive: true });
  writeFileSync(join(home, '.copilot', 'session-state', 'abc', 'events.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n{bad');
  const { events, warnings } = await run(home);
  check(events);
  assert.equal(events[0].session, 'abc');
  assert.equal(warnings.length, 1);
});
test('older flat jsonl and COPILOT_HOME', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cph-'));
  mkdirSync(join(dir, 'session-state'), { recursive: true });
  writeFileSync(join(dir, 'session-state', 'old.jsonl'), lines.map(l => JSON.stringify(l)).join('\n'));
  const { events } = await run(mkdtempSync(join(tmpdir(), 'cp-')), { COPILOT_HOME: dir });
  check(events);
});
test('history-session-state JSON document', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cp-'));
  mkdirSync(join(home, '.copilot', 'history-session-state'), { recursive: true });
  writeFileSync(join(home, '.copilot', 'history-session-state', 'h.json'), JSON.stringify({ timeline: lines }));
  writeFileSync(join(home, '.copilot', 'history-session-state', 'bad.json'), '{x');
  const { events, warnings } = await run(home);
  check(events);
  assert.equal(warnings.length, 1);
});
