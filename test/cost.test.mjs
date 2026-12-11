import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateCost, priceFor, PRICES_CHECKED } from '../skills/ai-year-in-review/scripts/cost.mjs';

const split = (input, output = 0, cacheRead = 0, cacheWrite = 0) => ({ input, output, cacheRead, cacheWrite });

test('cost sums split × price per million', () => {
  const p = priceFor('claude-sonnet-5-5');
  const r = estimateCost([{ model: 'claude-sonnet-5-5', split: split(1e6, 1e6) }]);
  assert.equal(r.usd, p.input + p.output);
});
test('unknown models are excluded, never NaN', () => {
  const r = estimateCost([
    { model: 'claude-sonnet-5-5', split: split(1e6) },
    { model: 'mystery-1', split: split(1e6) }]);
  assert.equal(r.pricedTokens, 1e6); assert.equal(r.totalTokens, 2e6); assert.ok(Number.isFinite(r.usd));
});
test('nothing priced gives null', () => {
  assert.equal(estimateCost([{ model: 'mystery-1', split: split(5) }]), null);
});
test('most specific family wins, dated ids match', () => {
  assert.equal(priceFor('claude-opus-5-5').input, 4);
  assert.equal(priceFor('claude-opus-5').input, 5);
  assert.equal(priceFor('claude-haiku-4-5-20251001').input, 1);
  assert.equal(priceFor('gpt-6.2-sol').output, 10);
  assert.equal(priceFor('nope'), null);
  assert.match(PRICES_CHECKED, /^\d{4}-\d{2}-\d{2}$/);
});
test('entries without a split are excluded from both totals', () => {
  const r = estimateCost([{ model: 'claude-opus-5', split: split(1e6) }, { model: 'claude-opus-5' }]);
  assert.equal(r.usd, 5); assert.equal(r.totalTokens, 1e6);
});

test('dated ids and minor versions resolve to the right family', () => {
  assert.equal(priceFor('claude-opus-4-5-20251101').input, 5);
  assert.equal(priceFor('claude-sonnet-5-20260301').input, 2);
  assert.equal(priceFor('claude-sonnet-5-20260301').cacheRead, 0.2);
  assert.equal(priceFor('claude-fable-5-20260301').cacheRead, 1);
  assert.equal(priceFor('claude-opus-4-6').output, 25);
  assert.equal(priceFor('claude-opus-5-5').input, 4);
  assert.equal(priceFor('claude-opus-5-5-20261101').input, 4);
  assert.equal(priceFor('claude-opus-5-20260101').input, 5);
});
test('older Claude families: Opus 4/4.1, Sonnet 4.x, Haiku 4.5', () => {
  assert.deepEqual(priceFor('claude-opus-4-1-20250805'), { input: 15, output: 75, cacheRead: 1.5, cacheWrite: 18.75 });
  assert.equal(priceFor('claude-opus-4-20250514').input, 15);
  assert.equal(priceFor('claude-sonnet-4-5-20250929').output, 15);
  assert.equal(priceFor('claude-haiku-4-5-20251001').cacheWrite, 1.25);
});
test('OpenAI GPT-5.x ids, exact so unlisted variants stay unpriced', () => {
  assert.equal(priceFor('gpt-5.2').output, 14);
  assert.equal(priceFor('gpt-5.4-mini').input, 0.75);
  assert.equal(priceFor('gpt-5.5-pro').input, 30);
  assert.equal(priceFor('gpt-5.3-codex').input, 1.75);
  assert.equal(priceFor('gpt-5.2-codex'), null);
  assert.equal(priceFor('gpt-5-codex'), null);
});
test('Gemini 3.x and 2.5 Flash-Lite families', () => {
  assert.equal(priceFor('gemini-3.1-pro-preview').output, 12);
  assert.equal(priceFor('gemini-3.6-flash').input, 0.75);
  assert.equal(priceFor('gemini-3-flash-preview').input, 0.5);
  assert.equal(priceFor('gemini-3.5-flash-lite').output, 2.5);
  assert.equal(priceFor('gemini-2.5-flash-lite').input, 0.1);
  assert.equal(priceFor('gemini-2.5-pro'), null);
});
