// Picks a shareable "The <Adjective> <Noun>" title from the two strongest traits in the stats.

const MIN_PROMPTS = 30;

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
    adjective: 'Nocturnal', noun: 'Night Owl',
    score: s => above(hourShare(s, 21, 4), 0.15, 0.5),
    proof: s => `${pct(hourShare(s, 21, 4))} of prompts between 9 pm and 4 am`,
  },
  {
    adjective: 'Early-Rising', noun: 'Early Bird',
    score: s => above(hourShare(s, 5, 9), 0.05, 0.25),
    proof: s => `${pct(hourShare(s, 5, 9))} of prompts between 5 and 9 am`,
  },
  {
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
    proof: s => `${num(s.subagents)} tasks handed to subagents`,
  },
  {
    // One tool is common, so even full loyalty only reaches 0.5.
    adjective: 'Loyal', noun: 'Loyalist',
    score: s => above(topSource(s)?.share, 0.85, 1.15),
    proof: s => `${pct(topSource(s).share)} of prompts in ${topSource(s).label}`,
  },
  {
    adjective: 'Polyglot', noun: 'Polyglot',
    score: s => above(inRotation(s), 2, 5),
    proof: s => `${inRotation(s)} assistants in rotation`,
  },
  {
    adjective: 'Relentless', noun: 'Marathoner',
    score: s => Math.max(above(s.totals.longestStreak, 7, 60), above(s.totals.activeDays, 120, 320)),
    proof: s => `${num(s.totals.longestStreak)}-day streak, ${num(s.totals.activeDays)} active days`,
  },
  {
    adjective: 'Weekend', noun: 'Weekend Warrior',
    score: s => above(weekendShare(s), 0.2, 0.5),
    proof: s => `${pct(weekendShare(s))} of prompts on weekends`,
  },
  {
    adjective: 'Courteous', noun: 'Diplomat',
    score: s => above((s.fun?.polite ?? 0) / (s.totals.prompts || 1), 0.02, 0.15),
    proof: s => `${pct(s.fun.polite / s.totals.prompts)} of prompts say please or thanks`,
  },
  {
    adjective: 'Supercharged', noun: 'Sprinter',
    score: s => above(burst(s), 3, 10),
    proof: s => `${num(s.fun.busiestDay.prompts)} prompts in one day, ${Math.round(burst(s))}x the usual`,
  },
];

/**
 * Builds the persona slide content from the finished stats object.
 * Missing fields (older exports) score 0. Ties keep the TRAITS order, so the output is deterministic.
 * @param {import('./stats.mjs').Stats} stats
 * @returns {{title:string, adjective:string, noun:string, proofs:string[]}|null} null under 30 prompts.
 */
export function persona(stats) {
  if (!(stats?.totals?.prompts >= MIN_PROMPTS)) return null;
  const ranked = TRAITS.map(t => ({ ...t, value: t.score(stats) }))
    .filter(t => t.value > 0)
    .sort((a, b) => b.value - a.value);
  const [top] = ranked;
  const second = ranked.find(t => t !== top && t.noun !== top.noun);
  const adjective = top?.adjective ?? 'Steady';
  const noun = second?.noun ?? 'Builder';
  const proofs = ranked.slice(0, 3).map(t => t.proof(stats));
  if (proofs.length < 2) proofs.push(`${num(stats.totals.prompts)} prompts`);
  if (proofs.length < 2) proofs.push(`${num(stats.totals.activeDays ?? 0)} active days`);
  return { title: `The ${adjective} ${noun}`, adjective, noun, proofs };
}
