import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../skills/ai-year-in-review/scripts/stats.mjs';

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
const sources = [
  { id: 'a', label: 'A', surface: 'cli' },
  { id: 'b', label: 'B', surface: 'web' },
];
const opts = { year: 2026, now: at(2026, 12, 20), sources };

test('only events inside the year and before now count', async () => {
  const events = [
    { source: 'a', kind: 'prompt', time: at(2025, 12, 31, 23) },
    { source: 'a', kind: 'prompt', time: at(2026, 1, 1, 0) },
    { source: 'a', kind: 'prompt', time: at(2026, 12, 25) },
  ];
  const s = await summarize(events, opts);
  assert.equal(s.totals.prompts, 1);
  assert.equal(s.sources.length, 1);
});

test('sources without events are omitted and metrics follow the fields seen', async () => {
  const events = [
    { source: 'a', kind: 'prompt', time: at(2026, 3, 2), session: 's1' },
    { source: 'a', kind: 'reply', time: at(2026, 3, 2), model: 'claude-opus-5', tokens: 100, tools: ['Edit'], linesAdded: 3 },
  ];
  const s = await summarize(events, opts);
  assert.deepEqual(s.sources.map(x => x.id), ['a']);
  assert.deepEqual(s.sources[0].metrics.sort(), ['lines', 'models', 'prompts', 'sessions', 'tokens', 'tools']);
  assert.equal(s.totals.assistants, 1);
});

test('streak, active days, busiest day and longest session use prompts only', async () => {
  const events = [
    { source: 'a', kind: 'prompt', time: at(2026, 3, 1), session: 'x' },
    { source: 'a', kind: 'prompt', time: at(2026, 3, 2, 9), session: 'x' },
    { source: 'a', kind: 'prompt', time: at(2026, 3, 2, 10), session: 'x' },
    { source: 'a', kind: 'prompt', time: at(2026, 3, 5), session: 'y' },
    { source: 'a', kind: 'reply', time: at(2026, 3, 9), tokens: 5 },
  ];
  const s = await summarize(events, opts);
  assert.equal(s.totals.activeDays, 3);
  assert.equal(s.totals.longestStreak, 2);
  assert.equal(s.fun.busiestDay.prompts, 2);
  assert.equal(s.fun.longestSession.prompts, 3);
  assert.equal(s.totals.tokens, 5);
});

test('rhythm, models, vendors, tools and subagents', async () => {
  const prompts = [23, 23, 1, 14].map(h => ({ source: 'a', kind: 'prompt', time: at(2026, 4, 1, h) }));
  const replies = [
    { source: 'a', kind: 'reply', time: at(2026, 4, 1), model: 'claude-opus-5', tokens: 10, tools: ['Agent', 'Task', 'Bash', 'exec', 'SubagentHandback', 'mcp__x__y'] },
    { source: 'a', kind: 'reply', time: at(2026, 4, 1), model: 'gpt-6.2-sol', tokens: 4 },
    { source: 'a', kind: 'reply', time: at(2026, 4, 1), model: 'mystery' },
  ];
  const s = await summarize([...prompts, ...replies], opts);
  assert.equal(s.rhythm, 'night owl');
  assert.deepEqual(s.models.map(m => m.vendor).sort(), ['Anthropic', 'OpenAI', 'Other']);
  assert.equal(s.subagents, 2);
  assert.equal(s.tools.find(t => t.name === 'Shell').count, 2);
  assert.equal(s.tools.find(t => t.name === 'Subagent').count, 2);
  assert.ok(!s.tools.some(t => /Handback|mcp__/.test(t.name)));
});

test('usage events add tokens but are not replies; models are ranked by weight', async () => {
  const events = [
    { source: 'a', kind: 'reply', time: at(2026, 4, 1), model: 'claude-small', tokens: 10 },
    { source: 'a', kind: 'reply', time: at(2026, 4, 1), model: 'claude-small', tokens: 10 },
    { source: 'a', kind: 'reply', time: at(2026, 4, 1), model: 'claude-big', tokens: 80 },
    { source: 'a', kind: 'usage', time: at(2026, 4, 2), model: 'claude-big', tokens: 900 },
    { source: 'a', kind: 'usage', time: at(2026, 4, 2), model: 'claude-small', tokens: 0 },
  ];
  const s = await summarize(events, opts);
  assert.equal(s.totals.replies, 3);
  assert.equal(s.totals.tokens, 1000);
  assert.ok(s.sources[0].metrics.includes('tokens'));
  assert.deepEqual(s.models.map(m => [m.model, m.replies, m.tokens]), [['claude-big', 1, 980], ['claude-small', 2, 20]]);
  assert.equal(s.models[0].weight, 0.98);
  assert.equal(s.models[1].weight, 2 / 3);
});

test('model weight guards division by zero', async () => {
  const s = await summarize([{ source: 'a', kind: 'reply', time: at(2026, 4, 1), model: 'm' }], opts);
  assert.equal(s.models[0].weight, 1);
  const none = await summarize([{ source: 'a', kind: 'prompt', time: at(2026, 4, 1), model: 'm' }], opts);
  assert.deepEqual(none.models, []);
});

test('a session event with an id is counted once, one without an id still counts', async () => {
  const events = [
    { source: 'a', kind: 'session', time: at(2026, 4, 1), session: 'x' },
    { source: 'a', kind: 'session', time: at(2026, 4, 2), session: 'x' },
    { source: 'a', kind: 'session', time: at(2026, 4, 3) },
    { source: 'a', kind: 'prompt', time: at(2026, 4, 3), session: 'p' },
  ];
  const s = await summarize(events, opts);
  assert.equal(s.totals.sessions, 3);
});
