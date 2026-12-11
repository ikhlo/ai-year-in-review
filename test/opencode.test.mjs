import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { read, id } from '../skills/ai-year-in-review/scripts/sources/opencode.mjs';

const run = async (home, env = {}) => {
  const events = [], warnings = [];
  for await (const e of read({ year: 2026, home, env, warn: m => warnings.push(m) })) events.push(e);
  return { events, warnings };
};
const fake = () => {
  const home = mkdtempSync(join(tmpdir(), 'oc-'));
  const root = join(home, '.local', 'share', 'opencode');
  mkdirSync(root, { recursive: true });
  return { home, root };
};
const T = Date.parse('2026-03-01T10:00:00Z');
const user = { id: 'msg_u', sessionID: 'ses_1', role: 'user', time: { created: T } };
const asst = { id: 'msg_a', sessionID: 'ses_1', role: 'assistant', time: { created: T + 5000 }, modelID: 'claude-sonnet-4', providerID: 'anthropic',
  tokens: { input: 10, output: 5, reasoning: 3, cache: { read: 100, write: 2 } } };
const userText = { id: 'prt_1', type: 'text', text: 'please /explain secret' };
const slash = { id: 'prt_2', type: 'text', text: '/review this' };
const toolPart = { id: 'prt_3', type: 'tool', tool: 'bash', callID: 'c' };

const check = events => {
  assert.deepEqual(events.map(e => e.kind), ['prompt', 'reply']);
  assert.equal(events[0].polite, true);
  assert.equal(events[1].tokens, 120);
  assert.deepEqual(events[1].tokenSplit, { input: 10, output: 8, cacheRead: 100, cacheWrite: 2 });
  assert.equal(events[1].model, 'claude-sonnet-4');
  assert.deepEqual(events[1].tools, ['bash']);
  for (const e of events) {
    assert.equal(e.source, id);
    if (e.kind === 'prompt') assert.deepEqual(e.terms, ['secret']);
    assert.ok(!JSON.stringify(e, (k, v) => (k === 'terms' ? undefined : v)).includes('secret'));
  }
};

test('absent tool yields nothing', async () => {
  assert.equal((await run(mkdtempSync(join(tmpdir(), 'oc-')))).events.length, 0);
});
test('legacy JSON storage, with a broken file', async () => {
  const { home, root } = fake();
  const put = (dir, name, o) => {
    mkdirSync(join(root, 'storage', ...dir), { recursive: true });
    writeFileSync(join(root, 'storage', ...dir, name), typeof o === 'string' ? o : JSON.stringify(o));
  };
  put(['message', 'ses_1'], 'msg_u.json', user);
  put(['message', 'ses_1'], 'msg_a.json', asst);
  put(['message', 'ses_1'], 'msg_bad.json', '{nope');
  put(['part', 'msg_u'], 'prt_1.json', userText);
  put(['part', 'msg_a'], 'prt_3.json', toolPart);
  const { events, warnings } = await run(home);
  check(events.sort((a, b) => a.time - b.time));
  assert.equal(warnings.length, 1);
});
test('XDG_DATA_HOME is honoured', async () => {
  const { home } = fake();
  const xdg = mkdtempSync(join(tmpdir(), 'xdg-'));
  mkdirSync(join(xdg, 'opencode', 'storage', 'message', 's'), { recursive: true });
  writeFileSync(join(xdg, 'opencode', 'storage', 'message', 's', 'm.json'), JSON.stringify(user));
  assert.equal((await run(home, { XDG_DATA_HOME: xdg })).events.length, 1);
});
test('SQLite database', async () => {
  const { home, root } = fake();
  const db = new DatabaseSync(join(root, 'opencode.db'));
  db.exec('CREATE TABLE session (id TEXT PRIMARY KEY, time_created INTEGER); CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);'
    + 'CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);');
  const { id: _a, sessionID: _b, ...userData } = user;
  const { id: _c, sessionID: _d, ...asstData } = asst;
  const m = db.prepare('INSERT INTO message VALUES (?,?,?,?)');
  m.run('msg_u', 'ses_1', T, JSON.stringify(userData));
  m.run('msg_a', 'ses_1', T + 5000, JSON.stringify(asstData));
  const p = db.prepare('INSERT INTO part VALUES (?,?,?,?,?)');
  p.run('prt_1', 'msg_u', 'ses_1', T, JSON.stringify(userText));
  p.run('prt_3', 'msg_a', 'ses_1', T, JSON.stringify(toolPart));
  db.close();
  const { events, warnings } = await run(home);
  check(events.sort((a, b) => a.time - b.time));
  assert.equal(warnings.length, 0);
});
test('unknown database layout warns without crashing', async () => {
  const { home, root } = fake();
  const db = new DatabaseSync(join(root, 'opencode.db'));
  db.exec('CREATE TABLE other (x TEXT)');
  db.close();
  const { events, warnings } = await run(home);
  assert.equal(events.length, 0);
  assert.equal(warnings.length, 1);
});
test('slash command is kept as a name only', async () => {
  const { home, root } = fake();
  mkdirSync(join(root, 'storage', 'message', 's'), { recursive: true });
  mkdirSync(join(root, 'storage', 'part', 'msg_u'), { recursive: true });
  writeFileSync(join(root, 'storage', 'message', 's', 'u.json'), JSON.stringify(user));
  writeFileSync(join(root, 'storage', 'part', 'msg_u', 'p.json'), JSON.stringify(slash));
  const { events } = await run(home);
  assert.equal(events[0].command, '/review');
  assert.ok(!JSON.stringify(events).includes('this'));
});
