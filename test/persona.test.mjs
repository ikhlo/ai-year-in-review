import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { persona } from '../skills/ai-year-in-review/scripts/persona.mjs';

/** Hours with `count` prompts spread evenly over the given hours. */
const spread = (count, hours) => {
  const out = Array(24).fill(0);
  for (let i = 0; i < count; i++) out[hours[i % hours.length]]++;
  return out;
};

/** A plain 9-to-5 weekday user who stands out on nothing. */
const base = (over = {}) => ({
  hours: spread(100, [9, 10, 11, 14, 15, 16]),
  weekdays: [20, 20, 20, 20, 20, 0, 0],
  totals: { prompts: 100, activeDays: 20, longestStreak: 3, assistants: 2 },
  sources: [
    { id: 'a', label: 'A', prompts: 70, share: 0.7 },
    { id: 'b', label: 'B', prompts: 30, share: 0.3 },
  ],
  subagents: 0,
  fun: { polite: 0, oneWordShare: 0.05, avgWords: 15, busiestDay: { time: 0, prompts: 10 } },
  ...over,
});

test('null under 30 prompts', () => {
  assert.equal(persona(base({ totals: { ...base().totals, prompts: 29 } })), null);
});

test('night-heavy terse user', () => {
  const hours = spread(40, [9, 10, 11, 14, 15, 16]);
  for (const [h, n] of [[22, 15], [23, 15], [0, 15], [1, 15]]) hours[h] = n;
  const p = persona(base({ hours, fun: { ...base().fun, oneWordShare: 0.5 } }));
  assert.equal(p.adjective, 'Nocturnal');
  assert.equal(p.noun, 'Commander');
  assert.equal(p.title, 'The Nocturnal Commander');
  assert.ok(p.proofs.length >= 2 && p.proofs.length <= 3);
  assert.ok(p.proofs.filter(line => line.includes('%')).length >= 2, p.proofs.join(' | '));
});

test('distinct outcomes', () => {
  const profiles = [
    base({ hours: spread(100, [22, 23, 0, 1, 2]) }),
    base({ hours: spread(100, [6, 7, 8, 10]) }),
    base({ fun: { ...base().fun, avgWords: 120 } }),
    base({ subagents: 80 }),
    base({ sources: ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, label: id, prompts: 20, share: 0.2 })) }),
    base({ totals: { ...base().totals, longestStreak: 90, activeDays: 250 } }),
  ];
  const titles = new Set(profiles.map(s => persona(s).title));
  assert.ok(titles.size >= 5, [...titles].join(', '));
});

test('deterministic', () => {
  const s = base({ subagents: 40, fun: { ...base().fun, polite: 20 } });
  assert.deepEqual(persona(s), persona(structuredClone(s)));
});

test('older stats without word fields still get a clean persona', () => {
  const sample = JSON.parse(readFileSync(new URL('./fixtures/sample-stats.json', import.meta.url), 'utf8'));
  const p = persona(sample);
  assert.match(p.title, /^The [A-Z][\w-]+ [A-Z][\w -]+$/);
  assert.ok(p.proofs.length >= 2 && p.proofs.length <= 3);
  assert.ok(p.proofs.every(line => /\d/.test(line) && !/NaN|undefined|Infinity/.test(line)), p.proofs.join(' | '));
});
