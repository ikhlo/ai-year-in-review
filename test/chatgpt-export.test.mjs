import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as chatgpt from '../skills/ai-year-in-review/scripts/sources/chatgpt-export.mjs';
import * as claude from '../skills/ai-year-in-review/scripts/sources/claude-export.mjs';

const node = (id, parent, children, role, time, text, extra = {}) => ({
  id, parent, children,
  message: role && { author: { role }, create_time: time, content: { parts: [text] }, metadata: extra },
});

const convo = {
  id: 'c1', title: 'secret title', create_time: 1700000000, update_time: 1700000100, current_node: 'a2',
  mapping: {
    root: node('root', null, ['u1']),
    u1: node('u1', 'root', ['a1', 'a2'], 'user', 1700000010, 'hello please secret'),
    a1: node('a1', 'u1', [], 'assistant', 1700000020, 'abandoned', { model_slug: 'gpt-old' }),
    a2: node('a2', 'u1', ['s1'], 'assistant', 1700000030, 'kept', { model_slug: 'gpt-5' }),
    s1: node('s1', 'a2', ['u2'], 'system', 1700000031, 'sys'),
    u2: node('u2', 's1', ['h1'], 'user', null, 'no time'),
    h1: node('h1', 'u2', [], 'user', 1700000040, 'hidden', { is_visually_hidden_from_conversation: true }),
  },
};
convo.current_node = 'h1';

const tmp = data => {
  const dir = mkdtempSync(join(tmpdir(), 'cg-'));
  writeFileSync(join(dir, 'conversations.json'), JSON.stringify(data));
  return dir;
};
const collect = async (dir, warn = () => {}) => {
  const out = [];
  for await (const e of chatgpt.read({ dir, warn })) out.push(e);
  return out;
};

test('chatgpt: walks active branch only, falls back to conversation time, skips system/hidden', async () => {
  const events = await collect(tmp([convo]));
  assert.deepEqual(events.map(e => [e.kind, e.time, e.model]), [
    ['prompt', 1700000010000, undefined],
    ['reply', 1700000030000, 'gpt-5'],
    ['prompt', 1700000000000, undefined],
  ]);
  assert.equal(events[0].polite, true);
  assert.equal(events[0].session, 'c1');
  assert.ok(events.every(e => !('text' in e)) && !JSON.stringify(events).includes('secret '));
  assert.ok(events[0].terms.length > 0, 'prompt words are counted');
});

test('chatgpt: matches only its own format', () => {
  assert.equal(chatgpt.matches(tmp([convo])), true);
  assert.equal(chatgpt.matches(tmp([{ chat_messages: [] }])), false);
  assert.equal(claude.matches(tmp([convo])), false);
});

test('chatgpt: bad data warns instead of throwing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cg-'));
  writeFileSync(join(dir, 'conversations.json'), '{nope');
  const warnings = [];
  assert.deepEqual(await collect(dir, m => warnings.push(m)), []);
  assert.equal(warnings.length, 1);
});

test('too-large export files warn about size, and still count as a match', async () => {
  const big = file => {
    const dir = mkdtempSync(join(tmpdir(), 'cg-'));
    writeFileSync(join(dir, file), '');
    truncateSync(join(dir, file), 600 * 1024 * 1024);
    return dir;
  };
  const gptDir = big('conversations.json');
  const claudeDir = big('conversations.json');
  for (const [mod, dir] of [[chatgpt, gptDir], [claude, claudeDir]]) {
    const warnings = [];
    for await (const _ of mod.read({ dir, warn: m => warnings.push(m) })) assert.fail('no events expected');
    assert.deepEqual(warnings, ['export file too large to read (over ~500 MB)']);
    assert.equal(mod.matches(dir), true);
  }
});
