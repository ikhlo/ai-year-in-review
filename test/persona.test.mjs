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
  for (const k of ['oneWordShare', 'avgWords', 'topWord']) delete sample.fun[k];
  const p = persona(sample);
  assert.match(p.title, /^The [A-Z][\w-]+ [A-Z][\w -]+$/);
  assert.ok(p.proofs.length >= 2 && p.proofs.length <= 3);
  assert.ok(p.proofs.every(line => /\d/.test(line) && !/NaN|undefined|Infinity/.test(line)), p.proofs.join(' | '));
});

/** A light user: every trait sits just above its baseline. Peaks at `peakHour` and `peakDay` (0 = Monday). */
const light = (peakHour, peakDay) => {
  const hours = Array(24).fill(0);
  Object.assign(hours, { 21: 12, 22: 10, 23: 6, 0: 4, 1: 2, 5: 2, 6: 4, 7: 4, 8: 4 }); // 17% night, 7% early
  for (const h of [9, 10, 11, 14, 15, 16]) hours[h] = 20;
  hours[peakHour] += 32;
  const weekdays = [30, 30, 30, 30, 36, 22, 22]; // 22% weekend
  weekdays[peakDay] += 30;
  weekdays[(peakDay + 1) % 5] -= 30;
  return base({
    hours, weekdays,
    totals: { prompts: 200, activeDays: 130, longestStreak: 9, assistants: 2 },
    sources: [{ id: 'a', label: 'A', prompts: 172, share: 0.86 }, { id: 'b', label: 'B', prompts: 28, share: 0.14 }],
    subagents: 12,
    fun: { polite: 6, oneWordShare: 0.12, avgWords: 22, busiestDay: { time: 0, prompts: 5 } },
  });
};

test('a light user gets a shape-based title and strong proofs', () => {
  const p = persona(light(14, 1));
  assert.doesNotMatch(p.title, /Steady|Builder/);
  assert.ok(p.proofs.length >= 2 && p.proofs.length <= 3, p.proofs.join(' | '));
  for (const line of p.proofs) {
    const share = line.match(/(\d+)%/);
    assert.ok(!share || Number(share[1]) >= 5, line);
  }
});

test('two light users with different shapes get different titles', () => {
  assert.notEqual(persona(light(14, 1)).title, persona(light(10, 3)).title);
});

test('the noun never comes from the opposite trait or repeats the adjective', () => {
  const nightAndEarly = base({
    hours: spread(100, [22, 23, 0, 1, 2, 22, 23, 0, 6, 7]),
    weekdays: [15, 15, 15, 15, 10, 15, 15],
  });
  const p = persona(nightAndEarly);
  assert.equal(p.adjective, 'Nocturnal');
  assert.equal(p.noun, 'Weekend Warrior');

  const loyalAndPolyglot = base({
    sources: [{ id: 'a', label: 'A', prompts: 100, share: 1 }, ...['b', 'c'].map(id => ({ id, label: id, prompts: 30, share: 0.3 }))],
    fun: { ...base().fun, polite: 4 },
  });
  const q = persona(loyalAndPolyglot);
  assert.equal(q.adjective, 'Loyal');
  assert.notEqual(q.noun, 'Polyglot');
  assert.ok(!q.noun.split(' ').includes(q.adjective));
});

test('share claims need at least 50 prompts', () => {
  const s = base({ totals: { ...base().totals, prompts: 40, longestStreak: 12 }, weekdays: [0, 0, 0, 0, 0, 20, 20], hours: spread(40, [10]) });
  const p = persona(s);
  assert.ok(p.proofs.every(line => !line.includes('%')), p.proofs.join(' | '));
  assert.ok(p.proofs.length >= 2);
});

test('missing subagents and streak fields never throw', () => {
  const s = base({ subagents: undefined, totals: { prompts: 100 } });
  assert.doesNotThrow(() => persona(s));
});
