// Picks a shareable "The <Adjective> <Noun>" title from the two strongest traits in the stats.

const MIN_PROMPTS = 30;
// Below this a trait still ranks for the title but its proof is too weak to show.
const STRONG = 0.2;
// Below this, "X% of prompts" claims are too noisy to show.
const MIN_SHARE_PROMPTS = 50;

/** How far `value` sits from a typical `base` toward a rare `high`, clamped to 0..1. */
const above = (value, base, high) => Math.min(1, Math.max(0, ((value || 0) - base) / (high - base)));
const pct = share => `${Math.round(share * 100)}%`;
const num = n => n.toLocaleString('en-US');

/** Share of prompts in the local hours `from` (inclusive) to `to` (exclusive), wrapping past midnight. */
function hourShare(stats, from, to) {
  const hours = stats.hours ?? [];
  let n = 0;
  for (let h = from; h !== to; h = (h + 1) % 24) n += hours[h] ?? 0;
  return n / (stats.totals.prompts || 1);
}

const weekendShare = s => ((s.weekdays?.[5] ?? 0) + (s.weekdays?.[6] ?? 0)) / (s.totals.prompts || 1);
const topSource = s => s.sources?.find(x => x.prompts > 0);
const inRotation = s => (s.sources ?? []).filter(x => x.share >= 0.05).length;
const burst = s => {
  const mean = s.totals.prompts / (s.totals.activeDays || 1);
  return (s.fun?.busiestDay?.prompts ?? 0) / mean;
};

// Bases are a typical user, highs a rare one; tune them, not the sort.
const TRAITS = [
  {
    id: 'night', opposite: 'early', share: true,
    adjective: 'Nocturnal', noun: 'Night Owl',
    score: s => above(hourShare(s, 21, 4), 0.15, 0.5),
    proof: s => `${pct(hourShare(s, 21, 4))} of prompts between 9 pm and 4 am`,
  },
  {
    id: 'early', opposite: 'night', share: true,
    adjective: 'Early-Rising', noun: 'Early Bird',
    score: s => above(hourShare(s, 5, 9), 0.05, 0.25),
    proof: s => `${pct(hourShare(s, 5, 9))} of prompts between 5 and 9 am`,
  },
  {
    share: true,
    adjective: 'Terse', noun: 'Commander',
    score: s => above(s.fun?.oneWordShare, 0.1, 0.5),
    proof: s => `${pct(s.fun.oneWordShare)} of prompts are a single word`,
  },
  {
    adjective: 'Eloquent', noun: 'Novelist',
    score: s => above(s.fun?.avgWords, 20, 80),
    proof: s => `${num(Math.round(s.fun.avgWords))} words per prompt on average`,
  },
  {
    adjective: 'Delegating', noun: 'Delegator',
    score: s => above((s.subagents ?? 0) / (s.totals.prompts || 1), 0.05, 0.5),
    proof: s => `${num(s.subagents ?? 0)} tasks handed to subagents`,
  },
  {
    // One tool is common, so even full loyalty only reaches 0.5.
    id: 'loyal', opposite: 'polyglot', share: true,
    adjective: 'Loyal', noun: 'Loyalist',
    score: s => above(topSource(s)?.share, 0.85, 1.15),
    proof: s => `${pct(topSource(s).share)} of prompts in ${topSource(s).label}`,
  },
  {
    id: 'polyglot', opposite: 'loyal',
    adjective: 'Polyglot', noun: 'Polyglot',
    score: s => above(inRotation(s), 2, 5),
    proof: s => `${inRotation(s)} assistants used regularly`,
  },
  {
    id: 'relentless',
    adjective: 'Relentless', noun: 'Marathoner',
    score: s => Math.max(above(s.totals.longestStreak, 7, 60), above(s.totals.activeDays, 120, 320)),
    proof: s => `${num(s.totals.longestStreak ?? 0)}-day streak, ${num(s.totals.activeDays ?? 0)} active days`,
  },
  {
    share: true,
    adjective: 'Weekend', noun: 'Weekend Warrior',
    score: s => above(weekendShare(s), 0.2, 0.5),
    proof: s => `${pct(weekendShare(s))} of prompts on weekends`,
  },
  {
    share: true,
    adjective: 'Courteous', noun: 'Diplomat',
    score: s => above((s.fun?.polite ?? 0) / (s.totals.prompts || 1), 0.02, 0.15),
    proof: s => `${pct(s.fun.polite / s.totals.prompts)} of prompts say please or thanks`,
  },
  {
    id: 'bursty',
    adjective: 'Supercharged', noun: 'Sprinter',
    score: s => above(burst(s), 3, 10),
    proof: s => `${num(s.fun.busiestDay.prompts)} prompts in one day, ${Math.round(burst(s))}x the usual`,
  },
];

// Fallback words from the person's shape when no trait stands out: peak hour → adjective, peak weekday → noun.
const HOUR_WORDS = [[5, 'Midnight'], [9, 'Sunrise'], [12, 'Morning'], [14, 'Midday'], [18, 'Afternoon'], [21, 'Evening'], [24, 'Late-Night']];
const DAY_NOUNS = ['Kickstarter', 'Tactician', 'Workhorse', 'Strategist', 'Finisher', 'Tinkerer', 'Dreamer'];
const peak = counts => (counts?.length ? counts.indexOf(Math.max(...counts)) : 0);
const hourWord = s => HOUR_WORDS.find(([end]) => peak(s.hours) < end)[1];
const dayNoun = s => DAY_NOUNS[peak(s.weekdays)];

/** Neutral facts that fill the proof slots; `skip` names the trait whose proof already says it. */
const FILLERS = [
  { skip: 'relentless', ok: s => s.totals.longestStreak >= 3, line: s => `${num(s.totals.longestStreak)}-day streak` },
  { ok: () => true, line: s => `${num(s.totals.prompts)} prompts in total` },
  { skip: 'bursty', ok: s => s.fun?.busiestDay?.prompts > 0, line: s => `${num(s.fun.busiestDay.prompts)} prompts on the busiest day` },
  { skip: 'relentless', ok: s => s.totals.activeDays > 0, line: s => `${num(s.totals.activeDays)} active days` },
];

/**
 * Builds the persona slide content from the finished stats object.
 * The top trait gives the adjective and the next compatible one the noun; when no trait reaches STRONG,
 * the title comes from the peak hour and weekday instead. Proofs show only strong traits, then neutral facts.
 * Missing fields (older exports) score 0. Ties keep the TRAITS order, so the output is deterministic.
 * @param {import('./stats.mjs').Stats} stats
 * @returns {{title:string, adjective:string, noun:string, proofs:string[]}|null} null under 30 prompts.
 */
export function persona(stats) {
  if (!(stats?.totals?.prompts >= MIN_PROMPTS)) return null;
  const ranked = TRAITS.map(t => ({ ...t, value: t.score(stats) }))
    .filter(t => t.value > 0)
    .sort((a, b) => b.value - a.value);
  const top = ranked[0]?.value >= STRONG ? ranked[0] : null;
  const second = top && ranked.find(t => t !== top && t.noun !== top.noun && t.id !== top.opposite);
  const adjective = top?.adjective ?? hourWord(stats);
  const noun = second?.noun ?? dayNoun(stats);

  const shown = ranked
    .filter(t => t.value >= STRONG && (!t.share || stats.totals.prompts >= MIN_SHARE_PROMPTS))
    .slice(0, 3);
  const proofs = shown.map(t => t.proof(stats));
  for (const f of FILLERS) {
    if (proofs.length >= 3) break;
    if (f.ok(stats) && !shown.some(t => t.id && t.id === f.skip)) proofs.push(f.line(stats));
  }
  return { title: `The ${adjective} ${noun}`, adjective, noun, proofs };
}
