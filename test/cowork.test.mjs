import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as source from '../skills/ai-year-in-review/scripts/sources/cowork.mjs';

const jsonl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';
const collect = async home => {
  const events = [];
  for await (const e of source.read({ year: 2026, home, env: {}, warn: () => {} })) events.push(e);
  return events;
};

test('absent app yields nothing', async () => {
  assert.deepEqual(await collect(mkdtempSync(join(tmpdir(), 'cw-'))), []);
});

test('typed prompts only, replies with tokens from the nested transcript, no text or paths', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cw-'));
  const session = join(source.desktopDir({ home, env: {} }), 'local-agent-mode-sessions', 'org', 'acct', 'local_abc');
  const project = join(session, '.claude', 'projects', 'p1');
  mkdirSync(project, { recursive: true });
  const stamp = new Date(2026, 2, 4, 17).toISOString();
  writeFileSync(join(session, 'audit.jsonl'), jsonl([
    { type: 'system', subtype: 'init', _audit_timestamp: stamp },
    { type: 'user', message: { role: 'user', content: 'please /Users/secret/file banana' }, _audit_timestamp: stamp },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'out' }] }, _audit_timestamp: stamp },
    { type: 'user', isReplay: true, message: { role: 'user', content: 'replayed' }, _audit_timestamp: stamp },
  ]));
  writeFileSync(join(project, 'a.jsonl'), jsonl([{
    type: 'assistant', timestamp: stamp,
    message: { id: 'm1', model: 'claude-opus-5', usage: { input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 3, cache_read_input_tokens: 4 }, content: [] },
  }]));
  const events = await collect(home);
  assert.equal(events.filter(e => e.kind === 'prompt').length, 1);
  assert.equal(events[0].polite, true);
  assert.equal(events[0].session, 'local_abc');
  const [reply] = events.filter(e => e.kind === 'reply');
  assert.equal(reply.source, 'claude-cowork');
  assert.equal(reply.tokens, 10);
  assert.deepEqual(reply.tokenSplit, { input: 1, output: 2, cacheRead: 4, cacheWrite: 3 });
  assert.ok(!JSON.stringify(events).includes('secret') && !JSON.stringify(events).includes('replayed'));
});
