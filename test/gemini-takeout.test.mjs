import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as gemini from '../skills/ai-year-in-review/scripts/sources/gemini-takeout.mjs';

const items = [
  { header: 'Gemini Apps', title: 'Prompted thanks secret', time: '2025-05-01T08:00:00.000Z', products: ['Gemini Apps'] },
  { header: 'Gemini Apps', title: 'Used Gemini', time: 'bad', products: ['Gemini Apps'] },
];
const tmp = (folder, data) => {
  const root = mkdtempSync(join(tmpdir(), 'gm-'));
  const dir = join(root, 'Takeout', 'My Activity', folder);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'MyActivity.json'), JSON.stringify(data));
  return root;
};

test('gemini: prompts only, finite time, no text', async () => {
  const events = [];
  for await (const e of gemini.read({ dir: tmp('Gemini Apps', items), warn() {} })) events.push(e);
  assert.equal(events.length, 1);
  assert.deepEqual([events[0].source, events[0].kind, events[0].time, events[0].polite], ['gemini-web', 'prompt', Date.parse(items[0].time), true]);
  assert.ok(!JSON.stringify(events).includes('thanks secret'));
  assert.deepEqual([events[0].words, events[0].terms], [2, ['secret']], 'the Prompted prefix is not counted');
});

test('gemini: matches by folder name or by product, not other activity', () => {
  assert.equal(gemini.matches(tmp('Gemini Apps', items)), true);
  assert.equal(gemini.matches(tmp('Applications Gemini', items)), true);
  assert.equal(gemini.matches(tmp('Search', [{ header: 'Search', title: 'Searched for x', time: '2025-01-01T00:00:00Z', products: ['Search'] }])), false);
  assert.equal(gemini.matches(tmp('Assistant', items)), true);
});
