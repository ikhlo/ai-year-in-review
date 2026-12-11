import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import * as source from '../skills/ai-year-in-review/scripts/sources/codex.mjs';

const collect = async home => {
  const warnings = [];
  const events = [];
  for await (const e of source.read({ year: 2026, home, env: {}, warn: m => warnings.push(m) })) events.push(e);
  return { events, warnings };
};
const jsonl = rows => rows.map(r => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';
const iso = (h, min = 0) => new Date(2026, 5, 1, h, min).toISOString();
const userMsg = (ts, text) => ({ timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
const tokenCount = (ts, total, last) => ({
  timestamp: ts, type: 'event_msg',
  payload: { type: 'token_count', info: { total_token_usage: { total_tokens: total }, last_token_usage: { total_tokens: last } } },
});

test('missing directory yields nothing', async () => {
  const { events } = await collect(mkdtempSync(join(tmpdir(), 'cx-empty-')));
  assert.deepEqual(events, []);
});

test('prompts, injected context, token dedupe, tools, patch lines, broken lines, compressed files', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cx-'));
  const dir = join(home, '.codex', 'sessions', '2026', '06', '01');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(home, '.codex', 'archived_sessions'), { recursive: true });
  writeFileSync(join(home, '.codex', 'archived_sessions', 'rollout-x.jsonl.zst'), 'binary');
  writeFileSync(join(home, '.codex', 'archived_sessions', 'rollout-y.jsonl.zst'), zstdCompressSync(jsonl([userMsg(iso(10), 'archived prompt')])));
  const patch = '*** Begin Patch\n*** Update File: a.txt\n--- a\n+++ b\n+one\n+two\n-gone\n*** End Patch';
  writeFileSync(join(dir, 'rollout-2026-06-01T09-00-00-abc.jsonl'), jsonl([
    { timestamp: iso(9), type: 'session_meta', payload: { id: 'sess-1' } },
    { timestamp: iso(9), type: 'turn_context', payload: { model: 'gpt-6.2-astra' } },
    userMsg(iso(9), '<environment_context>cwd</environment_context>'),
    userMsg(iso(9, 1), 'thanks, please help'),
    userMsg(iso(9, 1), 'thanks, please help'),
    '{broken',
    { timestamp: iso(9, 2), type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', input: patch } },
    tokenCount(iso(9, 3), 100, 100),
    tokenCount(iso(9, 3), 100, 100),
    tokenCount(iso(9, 4), 250, 150),
  ]));
  const { events, warnings } = await collect(home);
  const prompts = events.filter(e => e.kind === 'prompt');
  const replies = events.filter(e => e.kind === 'reply');
  assert.equal(prompts.length, 2);
  const live = prompts.find(p => p.session === 'sess-1');
  assert.equal(live.polite, true);
  assert.equal(replies.reduce((n, r) => n + (r.tokens ?? 0), 0), 250);
  assert.equal(replies.length, 2);
  assert.equal(replies[0].model, 'gpt-6.2-astra');
  assert.deepEqual(replies[0].tools, ['exec']);
  assert.equal(replies[0].linesAdded, 2);
  assert.equal(replies[0].linesRemoved, 1);
  assert.ok(warnings.some(w => /decompressed/.test(w)));
});

test('explicit user_message events win over response_item messages', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cx-'));
  const dir = join(home, '.codex', 'sessions', '2026', '06', '01');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'rollout-b.jsonl'), jsonl([
    { timestamp: iso(10), type: 'event_msg', payload: { type: 'user_message', message: '/review now' } },
    userMsg(iso(10), '/review now'),
  ]));
  const { events } = await collect(home);
  assert.equal(events.length, 1);
  assert.equal(events[0].command, '/review');
});

test('token_count without total_token_usage is not dropped as a duplicate', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cx-'));
  const dir = join(home, '.codex', 'sessions', '2026', '06', '01');
  mkdirSync(dir, { recursive: true });
  const noTotal = (ts, last) => ({ timestamp: ts, type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { total_tokens: last } } } });
  writeFileSync(join(dir, 'rollout-c.jsonl'), jsonl([noTotal(iso(9, 1), 10), noTotal(iso(9, 2), 20), noTotal(iso(9, 3), 30)]));
  const { events } = await collect(home);
  assert.deepEqual(events.map(e => e.tokens), [10, 20, 30]);
});

test('prompts carry word stats and a hashed cwd project', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cx-'));
  const dir = join(home, '.codex', 'sessions', '2026', '06', '01');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'rollout-d.jsonl'), jsonl([
    { timestamp: iso(9), type: 'session_meta', payload: { id: 's', cwd: join(home, 'Projects', 'foo') } },
    userMsg(iso(10), 'refactor the parser'),
  ]));
  const { events } = await collect(home);
  assert.equal(events[0].words, 3);
  assert.deepEqual(events[0].terms, ['refactor', 'parser']);
  assert.match(events[0].project, /^[0-9a-f]{12}$/);
  assert.ok(!JSON.stringify(events).includes('Projects'));
});

test('token split: cached input is carved out of input, reasoning stays in output', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cx-'));
  const dir = join(home, '.codex', 'sessions', '2026', '06', '01');
  mkdirSync(dir, { recursive: true });
  const usage = { input_tokens: 20555, cached_input_tokens: 14976, output_tokens: 236, reasoning_output_tokens: 100, total_tokens: 20791 };
  writeFileSync(join(dir, 'rollout-c.jsonl'), jsonl([
    { timestamp: iso(9), type: 'turn_context', payload: { model: 'gpt-6.2-sol' } },
    { timestamp: iso(9, 1), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: usage, last_token_usage: usage } } },
    tokenCount(iso(9, 2), 30, 30),
  ]));
  const { events } = await collect(home);
  const [withSplit, without] = events.filter(e => e.kind === 'reply');
  assert.deepEqual(withSplit.tokenSplit, { input: 5579, output: 236, cacheRead: 14976, cacheWrite: 0 });
  assert.equal(Object.values(withSplit.tokenSplit).reduce((a, b) => a + b), withSplit.tokens);
  assert.equal(without.tokenSplit, undefined);
});

test('word stats count only what was typed, not attachments or references', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cx-'));
  const dir = join(home, '.codex', 'sessions', '2026', '06', '01');
  mkdirSync(dir, { recursive: true });
  const wrapped = '\n# Files mentioned by the user:\n\n## a.png: /tmp/a.png\nImage attachment: true\n\n## My request:\nfix layout';
  const refOnly = '\n## Referenced ChatGPT conversation:\nlong untrusted preview text';
  writeFileSync(join(dir, 'rollout-e.jsonl'), jsonl([userMsg(iso(9), wrapped), userMsg(iso(10), refOnly)]));
  const { events } = await collect(home);
  assert.equal(events.length, 2);
  assert.deepEqual(events.map(e => e.words), [2, undefined]);
  assert.deepEqual(events[0].terms, ['fix', 'layout']);
});
