import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { read, id } from '../skills/ai-year-in-review/scripts/sources/cursor.mjs';

const appData = home =>
  process.platform === 'darwin' ? join(home, 'Library', 'Application Support')
  : process.platform === 'win32' ? join(home, 'AppData', 'Roaming') : join(home, '.config');
const run = async home => {
  const events = [], warnings = [];
  const env = { APPDATA: join(home, 'AppData', 'Roaming') };
  for await (const e of read({ year: 2026, home, env, warn: m => warnings.push(m) })) events.push(e);
  return { events, warnings };
};
const makeDb = home => {
  const dir = join(appData(home), 'Cursor', 'User', 'globalStorage');
  mkdirSync(dir, { recursive: true });
  return join(dir, 'state.vscdb');
};

test('absent tool yields nothing', async () => {
  const { events, warnings } = await run(mkdtempSync(join(tmpdir(), 'cur-')));
  assert.equal(events.length, 0);
  assert.equal(warnings.length, 0);
});

test('reads composers and bubbles', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cur-'));
  const db = new DatabaseSync(makeDb(home));
  db.exec('CREATE TABLE cursorDiskKV (key TEXT PRIMARY KEY, value BLOB)');
  const put = (k, v) => db.prepare('INSERT INTO cursorDiskKV VALUES (?, ?)').run(k, JSON.stringify(v));
  put('composerData:c1', { createdAt: 1772359200000, modelConfig: { modelName: 'claude-x' } });
  put('bubbleId:c1:b1', { type: 1, createdAt: '2026-03-01T10:00:00.000Z', text: '/review thanks' });
  put('bubbleId:c1:b2', { type: 2, timingInfo: { clientStartTime: 1772359205000 }, text: 'secret', modelInfo: { modelName: 'gpt-x' } });
  put('bubbleId:c1:b3', { type: 2, text: 'no ts', tokenCount: { inputTokens: 7, outputTokens: 3 } });
  put('composerData:c2', {});
  put('bubbleId:c2:b1', { type: 1, text: 'no time anywhere' });
  db.close();
  const { events } = await run(home);
  assert.deepEqual(events.map(e => e.kind), ['prompt', 'reply', 'reply']);
  assert.equal(events[0].polite, true);
  assert.equal(events[0].command, '/review');
  assert.equal(events[1].model, 'gpt-x');
  assert.equal(events[2].model, 'claude-x');
  assert.equal(events[2].time, 1772359200000);
  assert.equal(events[2].tokens, 10);
  for (const e of events) assert.ok(!('text' in e) && !('content' in e) && Number.isFinite(e.time));
});

test('legacy ItemTable chat data', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cur-'));
  const db = new DatabaseSync(makeDb(home));
  db.exec('CREATE TABLE ItemTable (key TEXT PRIMARY KEY, value BLOB)');
  const tabs = [{ lastSendTime: 1772359200000, bubbles: [{ type: 'user', text: 'hi' }, { type: 'ai', text: 'yo' }] }];
  db.prepare('INSERT INTO ItemTable VALUES (?, ?)').run('workbench.panel.aichat.view.aichat.chatdata', JSON.stringify({ tabs }));
  db.close();
  const { events } = await run(home);
  assert.deepEqual(events.map(e => e.kind), ['prompt', 'reply']);
});

test('corrupt db warns without crashing', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cur-'));
  writeFileSync(makeDb(home), 'this is not sqlite at all, just text padding'.repeat(50));
  const { events, warnings } = await run(home);
  assert.equal(events.length, 0);
  assert.ok(warnings.length >= 1);
});
