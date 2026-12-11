import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as claude from '../skills/ai-year-in-review/scripts/sources/claude-export.mjs';

const data = [{
  uuid: 'u-1', name: 'private name', created_at: '2025-03-01T10:00:00Z',
  chat_messages: [
    { sender: 'human', created_at: '2025-03-01T10:00:01Z', text: 'merci secret', content: [{ type: 'text', text: 'merci secret' }] },
    { sender: 'assistant', created_at: '2025-03-01T10:00:05Z', text: 'answer secret', content: [] },
    { sender: 'human', created_at: 'garbage', text: 'x' },
  ],
}];
const tmp = d => {
  const dir = mkdtempSync(join(tmpdir(), 'cl-'));
  writeFileSync(join(dir, 'conversations.json'), JSON.stringify(d));
  return dir;
};

test('claude: yields prompts and replies without text', async () => {
  const events = [];
  for await (const e of claude.read({ dir: tmp(data), warn() {} })) events.push(e);
  assert.deepEqual(events.map(e => [e.source, e.kind, e.session]), [
    ['claude-ai', 'prompt', 'u-1'],
    ['claude-ai', 'reply', 'u-1'],
  ]);
  assert.equal(events[0].polite, true);
  assert.ok(!JSON.stringify(events).includes('merci secret'));
  assert.deepEqual(events[0].terms, ['secret']);
});

test('claude: matches only its own format', () => {
  assert.equal(claude.matches(tmp(data)), true);
  assert.equal(claude.matches(tmp([{ mapping: {} }])), false);
});
