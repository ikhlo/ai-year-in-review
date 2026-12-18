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

test('rhythm, models, vendors and subagents', async () => {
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
  assert.equal(s.tools, undefined);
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

const p = (source, m, d, extra = {}) => ({ source, kind: 'prompt', time: at(2026, m, d), ...extra });
const june = { ...opts, now: at(2026, 6, 15) };

test('monthly sums per source and leaves future months 0', async () => {
  const s = await summarize([p('a', 3, 2), p('a', 5, 2)], june);
  const want = Array(12).fill(0);
  want[2] = 1;
  want[4] = 1;
  assert.deepEqual(s.monthly.a, want);
});

test('projects count once across sources', async () => {
  const s = await summarize([p('a', 3, 2, { project: 'abc' }), p('b', 3, 3, { project: 'abc' }), p('a', 3, 4)], opts);
  assert.equal(s.totals.projects, 1);
});

test('top word merges extraWords', async () => {
  const s = await summarize([p('a', 3, 2, { terms: ['deploy'] }), p('a', 3, 3, { terms: ['deploy'] })],
    { ...opts, extraWords: [['deploy', 3], ['fix', 4]] });
  assert.deepEqual(s.fun.topWord, { word: 'deploy', count: 5 });
  assert.deepEqual(s.topWords[0], ['deploy', 5]);
  assert.equal((await summarize([p('a', 3, 2)], opts)).fun.topWord, null);
});

test('oneWordShare and avgWords', async () => {
  const words = [1, 3, 4, 4];
  const s = await summarize(words.map((w, i) => p('a', 3, 2 + i, { words: w, oneWord: w === 1 })), opts);
  assert.equal(s.fun.oneWordShare, 0.25);
  assert.equal(s.fun.avgWords, 3);
});

test('prompts with zero words do not change avgWords or oneWordShare', async () => {
  const events = [p('a', 3, 2, { words: 2 }), p('a', 3, 3, { words: 0, oneWord: false })];
  const s = await summarize(events, opts);
  assert.equal(s.fun.avgWords, 2);
  assert.equal(s.fun.oneWordShare, 0);
});

test('token equivalent picks the largest ladder entry <= total', async () => {
  const big = await summarize([{ source: 'a', kind: 'reply', time: at(2026, 3, 1), tokens: 6e9 }], opts);
  assert.match(big.tokenEquivalent.label, /Wikipedia/);
  assert.ok(big.tokenEquivalent.times >= 1);
  const tiny = await summarize([{ source: 'a', kind: 'reply', time: at(2026, 3, 1), tokens: 10 }], opts);
  assert.equal(tiny.tokenEquivalent, null);
});

test('linesSince is the first lines event', async () => {
  const s = await summarize([
    { source: 'a', kind: 'reply', time: at(2026, 5, 1), linesAdded: 1 },
    { source: 'a', kind: 'reply', time: at(2026, 3, 1), linesRemoved: 2 },
    { source: 'a', kind: 'reply', time: at(2026, 2, 1) },
  ], opts);
  assert.equal(s.linesSince, at(2026, 3, 1));
});

test('model split and cost sum tokenSplit', async () => {
  const split = { input: 1000, output: 500, cacheRead: 0, cacheWrite: 0 };
  const s = await summarize([
    { source: 'a', kind: 'reply', time: at(2026, 3, 1), model: 'claude-opus-4-5', tokens: 1500, tokenSplit: split },
    { source: 'a', kind: 'reply', time: at(2026, 3, 2), model: 'claude-opus-4-5', tokens: 1500, tokenSplit: split },
  ], opts);
  assert.deepEqual(s.models[0].split, { input: 2000, output: 1000, cacheRead: 0, cacheWrite: 0 });
  assert.equal(s.cost.totalTokens, 3000);
  assert.ok(s.cost.usd > 0);
});

test('summarize attaches the persona last', async () => {
  const events = Array.from({ length: 40 }, (_, i) => ({ source: 'a', kind: 'prompt', time: at(2026, 3, 1 + (i % 20), 23) }));
  const s = await summarize(events, opts);
  assert.equal(s.persona.adjective, 'Nocturnal');
  assert.equal((await summarize(events.slice(0, 5), opts)).persona, null);
});

test('cost totalTokens counts models without a split, so the caveat shows', async () => {
  const s = await summarize([
    { source: 'a', kind: 'reply', time: at(2026, 3, 1), model: 'gemini-9-unknown', tokens: 1e9 },
    { source: 'a', kind: 'reply', time: at(2026, 3, 2), model: 'claude-opus-4-5', tokens: 1000, tokenSplit: { input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 } },
  ], opts);
  assert.equal(s.cost.pricedTokens, 1000);
  assert.equal(s.cost.totalTokens, 1e9 + 1000);
});

test('linesSince ignores zero-line events and uses the latest source start', async () => {
  const s = await summarize([
    { source: 'a', kind: 'reply', time: at(2026, 2, 1), linesAdded: 0, linesRemoved: 0 },
    { source: 'a', kind: 'reply', time: at(2026, 3, 1), linesAdded: 5 },
    { source: 'b', kind: 'reply', time: at(2026, 5, 1), linesRemoved: 2 },
  ], opts);
  assert.equal(s.linesSince, at(2026, 5, 1));
});

test('dotted and dashed Claude ids count as one model', async () => {
  const events = [
    { source: 'a', kind: 'reply', time: at(2026, 4, 1), model: 'claude-opus-5-5', tokens: 10 },
    { source: 'b', kind: 'reply', time: at(2026, 4, 1), model: 'claude-opus-5.5', tokens: 5 },
    { source: 'b', kind: 'reply', time: at(2026, 4, 1), model: 'gpt-6.2-sol', tokens: 1 },
  ];
  const s = await summarize(events, opts);
  assert.deepEqual(s.models.map(m => [m.model, m.replies, m.tokens]), [['claude-opus-5-5', 2, 15], ['gpt-6.2-sol', 1, 1]]);
});
