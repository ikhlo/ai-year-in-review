import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const T = new Date(2026, 2, 1, 10).getTime();
const script = new URL('../skills/ai-year-in-review/scripts/review.mjs', import.meta.url).pathname;

function savedStats(extra) {
  const home = mkdtempSync(join(tmpdir(), 'rv-'));
  const dir = join(home, '.codex', 'sessions', '2026', '03', '01');
  mkdirSync(dir, { recursive: true });
  const line = (type, payload) => JSON.stringify({ timestamp: new Date(T).toISOString(), type, payload });
  writeFileSync(join(dir, 'rollout-1.jsonl'), [
    line('session_meta', { id: 'abc', cwd: '/Users/me/proj' }),
    line('turn_context', { model: 'gpt-5' }),
    ...Array.from({ length: 2 }, () => line('event_msg', { type: 'user_message', message: '/review' })),
    ...Array.from({ length: 5 }, () => line('event_msg', { type: 'user_message', message: 'please refactor banana parser' })),
    line('event_msg', { type: 'token_count', info: { last_token_usage: { input_tokens: 1000, output_tokens: 500, cached_input_tokens: 0 } } }),
  ].join('\n'));
  const out = join(home, 'stats.json');
  // The fake browser makes drawing fail after the stats file is written; only the file matters here.
  spawnSync(process.execPath, [script, '--year', '2026', '--only', 'codex', '--browser', process.execPath, '--out', join(home, 'o'), '--save-stats', out, ...extra],
    { env: { ...process.env, HOME: home }, encoding: 'utf8' });
  return JSON.parse(readFileSync(out, 'utf8'));
}

test('--no-cost, --no-persona, --no-top-word null their fields; topWords never saved', () => {
  const base = savedStats([]);
  assert.ok(!('topWords' in base));
  assert.ok(base.fun.topWord, 'control run has a top word');
  assert.ok(base.fun.topCommand, 'control run has a top command');
  const off = savedStats(['--no-cost', '--no-persona', '--no-top-word']);
  assert.equal(off.cost, null);
  assert.equal(off.persona, null);
  assert.equal(off.fun.topWord, null);
  assert.equal(off.fun.topCommand, null);
  assert.ok(!('topWords' in off));
});
