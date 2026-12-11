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
test('a model without a split counts as unpriced tokens only when it has none', () => {
  const r = estimateCost([{ model: 'claude-opus-5', split: split(1e6) }, { model: 'claude-opus-5' }]);
  assert.equal(r.usd, 5); assert.equal(r.totalTokens, 1e6);
});
