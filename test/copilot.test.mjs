import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { read, id } from '../skills/ai-year-in-review/scripts/sources/copilot.mjs';

const appData = home =>
  process.platform === 'darwin' ? join(home, 'Library', 'Application Support')
  : process.platform === 'win32' ? join(home, 'AppData', 'Roaming') : join(home, '.config');
const run = async home => {
  const events = [], warnings = [];
  const env = { APPDATA: join(home, 'AppData', 'Roaming') };
  for await (const e of read({ year: 2026, home, env, warn: m => warnings.push(m) })) events.push(e);
  return { events, warnings };
};
const fake = (...parts) => {
  const home = mkdtempSync(join(tmpdir(), 'cop-'));
  const dir = join(appData(home), ...parts);
  mkdirSync(dir, { recursive: true });
  return { home, dir };
};
const requests = [
  { requestId: 'r1', timestamp: 1772359200000, message: { text: '/explain this, thanks' }, modelId: 'copilot/gpt-5', response: [{ value: 'secret' }] },
  { requestId: 'r2', timestamp: 1772359300000, message: { text: 'plain' } },
];
const check = events => {
  assert.deepEqual(events.map(e => e.kind), ['prompt', 'reply', 'prompt']);
  assert.equal(events[0].command, '/explain');
  assert.equal(events[0].polite, true);
  assert.equal(events[1].model, 'gpt-5');
  for (const e of events) assert.ok(e.source === id && Number.isFinite(e.time) && !('text' in e) && !('content' in e));
};

test('absent tool yields nothing', async () => {
  assert.equal((await run(mkdtempSync(join(tmpdir(), 'cop-')))).events.length, 0);
});
test('old JSON workspace session', async () => {
  const { home, dir } = fake('Code', 'User', 'workspaceStorage', 'w1', 'chatSessions');
  writeFileSync(join(dir, 's.json'), JSON.stringify({ creationDate: 1772359200000, requests }));
  check((await run(home)).events);
});
test('new JSONL event-sourced session (insiders, empty window)', async () => {
  const { home, dir } = fake('Code - Insiders', 'User', 'globalStorage', 'emptyWindowChatSessions');
  const lines = [
    { kind: 0, v: { version: 3, requests: [] } },
    { kind: 2, k: ['requests'], v: [{ ...requests[0], response: undefined }, requests[1]] },
    { kind: 1, k: ['requests', 0, 'response'], v: [{ value: 'secret' }] },
  ];
  writeFileSync(join(dir, 's.jsonl'), lines.map(l => JSON.stringify(l)).join('\n'));
  check((await run(home)).events);
});
test('corrupt file warns without crashing', async () => {
  const { home, dir } = fake('VSCodium', 'User', 'workspaceStorage', 'w1', 'chatSessions');
  writeFileSync(join(dir, 's.json'), '{oops');
  const { events, warnings } = await run(home);
  assert.equal(events.length, 0);
  assert.ok(warnings.length >= 1);
});
