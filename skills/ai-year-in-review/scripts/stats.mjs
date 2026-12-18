// Turns AiEvent streams into the Stats object the slides render. 
import { PLUMBING_COMMANDS, yearRange } from './events.mjs';
import { estimateCost } from './cost.mjs';
import { persona } from './persona.mjs';

/**
 * @typedef {object} SourceStats
 * @property {string} id
 * @property {string} label
 * @property {'cli'|'ide'|'desktop'|'web'} surface
 * @property {number} prompts
 * @property {number} replies
 * @property {number} sessions
 * @property {number} tokens          0 when the source logs no tokens.
 * @property {number} share           prompts / totals.prompts, 0..1.
 * @property {number} first           Epoch ms of the first event in the year.
 * @property {number} last            Epoch ms of the last event in the year.
 * @property {string[]} metrics       Which kinds of data this source provided: 'prompts','tokens','models','tools','lines','sessions'.
 *
 * @typedef {object} Stats
 * @property {number} year
 * @property {number} through         Epoch ms of the last moment covered (now, or Dec 31 for past years).
 * @property {string} timeZone
 * @property {{prompts:number, replies:number, sessions:number, tokens:number, activeDays:number,
 *   longestStreak:number, linesAdded:number, linesRemoved:number, assistants:number}} totals
 * @property {SourceStats[]} sources  Sorted by prompts, desc. Only sources with at least one event.
 * @property {number[]} hours         24 prompt counts by local hour.
 * @property {number[]} weekdays      7 prompt counts, Monday first.
 * @property {number} peakHour
 * @property {number} peakWeekday     0 = Monday.
 * @property {'night owl'|'early bird'|'nine-to-fiver'} rhythm
 * @property {{model:string, vendor:string, replies:number, tokens:number, weight:number}[]} models  Top 12 by weight
 *   (the larger of the model's share of all tokens and of all replies, 0..1).
 * @property {Object<string, number[]>} monthly  Per source id: 12 prompt counts by local month.
 * @property {number|null} linesSince  Epoch ms from which every line-logging source has data (latest of their first changed-lines events).
 * @property {ReturnType<typeof estimateCost>} cost
 * @property {{label:string, times:number}|null} tokenEquivalent
 * @property {[string, number][]} topWords  Top 50, export only (review.mjs drops it before rendering and saving).
 * @property {number} subagents       Calls to subagent tools (Agent, Task).
 * @property {{polite:number, topCommand:{name:string,count:number}|null,
 *   busiestDay:{time:number, prompts:number}|null, longestSession:{prompts:number}|null}} fun
 * @property {string[]} warnings
 * @property {ReturnType<typeof persona>} persona
 */

const DAY_MS = 864e5;
const TOKENS_PER_WORD = 1.33;
// Word counts are rough public figures; the slide says "about".
const TOKEN_LADDER = [
  { label: 'an average novel', words: 90e3, source: 'typical 80-100k-word adult novel' },
  { label: 'a long book series', words: 1.1e6, source: 'Harry Potter series, about 1.08M words' },
  { label: 'English Wikipedia', words: 4.5e9, source: 'Wikipedia:Size of Wikipedia, about 4.5B words' },
].map(e => ({ ...e, tokens: e.words * TOKENS_PER_WORD }));

/** Largest ladder entry that fits in `total` tokens, with how many times it fits. */
function tokenEquivalent(total) {
  const entry = TOKEN_LADDER.findLast(e => e.tokens <= total);
  return entry ? { label: entry.label, times: Math.floor(total / entry.tokens) } : null;
}

const SUBAGENT_TOOLS = new Set(['Agent', 'Task']);

/** @param {string} id */
export function vendorOf(id) {
  if (/claude/i.test(id)) return 'Anthropic';
  if (/gpt|codex|(^|[^a-z])o\d/i.test(id)) return 'OpenAI';
  if (/gemini/i.test(id)) return 'Google';
  return 'Other';
}

/** Local calendar day number, so consecutive days differ by exactly 1 (DST safe). */
const dayNumber = d => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);

/** @param {number[]} counts index of the first maximum */
const argMax = counts => counts.indexOf(Math.max(...counts));

/** @param {Set<number>} days */
function longestStreak(days) {
  let best = 0;
  let run = 0;
  for (const day of [...days].sort((a, b) => a - b)) {
    run = days.has(day - 1) ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
}

/** @param {Map<string, number>} counts */
const topEntry = counts => {
  let best = null;
  for (const [name, count] of counts) if (!best || count > best.count) best = { name, count };
  return best;
};

/**
 * @param {AsyncIterable<import('./events.mjs').AiEvent>|Iterable<import('./events.mjs').AiEvent>} events
 * @param {{year:number, now?:number, extraWords?:[string, number][], sources:{id:string,label:string,surface:string}[], warnings?:string[]}} options
 * @returns {Promise<Stats>}
 */
export async function summarize(events, { year, now = Date.now(), sources, warnings = [], extraWords = [] }) {
  const { start, end } = yearRange(year);
  const through = Math.min(now, end - 1);
  const perSource = new Map(
    sources.map(s => [s.id, { ...s, prompts: 0, replies: 0, sessionIds: new Set(), sessionEvents: 0, tokens: 0,
      first: Infinity, last: 0, seen: 0, has: new Set() }]),
  );
  const hours = Array(24).fill(0);
  const weekdays = Array(7).fill(0);
  const days = new Map(); // day number -> {time, prompts}
  const sessionPrompts = new Map();
  const models = new Map();
  const monthly = Object.fromEntries(sources.map(s => [s.id, Array(12).fill(0)]));
  const projects = new Set();
  const wordCounts = new Map();
  for (const [w, n] of extraWords) wordCounts.set(w, (wordCounts.get(w) ?? 0) + n);
  let wordPrompts = 0;
  let wordTotal = 0;
  let oneWord = 0;
  const linesFirst = new Map(); // earliest changed-lines event per source
  const commands = new Map();
  let polite = 0;
  let subagents = 0;
  let linesAdded = 0;
  let linesRemoved = 0;

  for await (const e of events) {
    if (!(e.time >= start && e.time <= through)) continue;
    const src = perSource.get(e.source);
    if (!src) continue;
    if (e.kind === 'command') {
      if (e.command && !PLUMBING_COMMANDS.has(e.command)) commands.set(e.command, (commands.get(e.command) ?? 0) + 1);
      continue;
    }
    src.seen++;
    src.first = Math.min(src.first, e.time);
    src.last = Math.max(src.last, e.time);
    if (e.session) src.sessionIds.add(e.session);
    if (e.kind === 'session') {
      if (!e.session) src.sessionEvents++;
      src.has.add('sessions');
    }
    if (e.kind === 'prompt') {
      src.prompts++;
      src.has.add('prompts');
      const d = new Date(e.time);
      hours[d.getHours()]++;
      monthly[e.source][d.getMonth()]++;
      if (e.project) projects.add(e.project);
      if (e.words > 0) {
        wordPrompts++;
        wordTotal += e.words;
        if (e.oneWord) oneWord++;
      }
      for (const w of e.terms ?? []) wordCounts.set(w, (wordCounts.get(w) ?? 0) + 1);
      weekdays[(d.getDay() + 6) % 7]++;
      const key = dayNumber(d);
      const day = days.get(key) ?? { time: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), prompts: 0 };
      day.prompts++;
      days.set(key, day);
      if (e.session) sessionPrompts.set(e.session, (sessionPrompts.get(e.session) ?? 0) + 1);
      if (e.polite) polite++;
      if (e.command && !PLUMBING_COMMANDS.has(e.command)) commands.set(e.command, (commands.get(e.command) ?? 0) + 1);
    }
    if (e.kind === 'reply') src.replies++;
    if (e.session) src.has.add('sessions');
    if (e.tokens != null) {
      src.tokens += e.tokens;
      src.has.add('tokens');
    }
    if (e.model) {
      src.has.add('models');
      if (e.kind === 'reply' || e.kind === 'usage') {
        // Copilot CLI and OpenCode write claude-opus-5.5, Claude Code claude-opus-5-5: one model, one price.
        const id = /^claude-/.test(e.model) ? e.model.replaceAll('.', '-') : e.model;
        const m = models.get(id) ?? { model: id, vendor: vendorOf(id), replies: 0, tokens: 0, split: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
        if (e.kind === 'reply') m.replies++;
        m.tokens += e.tokens ?? 0;
        for (const k in m.split) m.split[k] += e.tokenSplit?.[k] ?? 0;
        models.set(id, m);
      }
    }
    if (e.tools) {
      src.has.add('tools');
      for (const raw of e.tools) {
        if (SUBAGENT_TOOLS.has(raw)) subagents++;
      }
    }
    if (e.linesAdded != null || e.linesRemoved != null) {
      src.has.add('lines');
      if (e.linesAdded > 0 || e.linesRemoved > 0) linesFirst.set(e.source, Math.min(linesFirst.get(e.source) ?? Infinity, e.time));
      linesAdded += e.linesAdded ?? 0;
      linesRemoved += e.linesRemoved ?? 0;
    }
  }

  const totalPrompts = hours.reduce((a, b) => a + b, 0);
  const sourceStats = [...perSource.values()]
    .filter(s => s.seen > 0)
    .map(s => ({
      id: s.id, label: s.label, surface: s.surface, prompts: s.prompts, replies: s.replies,
      sessions: s.sessionIds.size + s.sessionEvents, tokens: s.tokens,
      share: totalPrompts ? s.prompts / totalPrompts : 0, first: s.first, last: s.last, metrics: [...s.has],
    }))
    .sort((a, b) => b.prompts - a.prompts);

  const share = (from, to) => hours.slice(from, to).reduce((a, b) => a + b, 0) / (totalPrompts || 1);
  const night = share(0, 5) + share(22, 24);
  const rhythm = night > 0.25 ? 'night owl' : share(5, 10) > 0.25 ? 'early bird' : 'nine-to-fiver';
  const busiest = [...days.values()].reduce((b, d) => (!b || d.prompts > b.prompts ? d : b), null);
  const longest = Math.max(0, ...sessionPrompts.values());
  const allTokens = sum([...models.values()], 'tokens');
  const allReplies = sum([...models.values()], 'replies');
  const topModels = [...models.values()]
    .map(m => ({ ...m, weight: Math.max(allTokens ? m.tokens / allTokens : 0, allReplies ? m.replies / allReplies : 0) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 12);

  const topWords = [...wordCounts].sort((a, b) => b[1] - a[1]).slice(0, 50);

  const stats = {
    year,
    through,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    totals: {
      prompts: totalPrompts,
      replies: sum(sourceStats, 'replies'),
      sessions: sum(sourceStats, 'sessions'),
      tokens: sum(sourceStats, 'tokens'),
      activeDays: days.size,
      longestStreak: longestStreak(new Set(days.keys())),
      linesAdded,
      linesRemoved,
      assistants: sourceStats.length,
      projects: projects.size,
    },
    sources: sourceStats,
    monthly,
    hours,
    weekdays,
    peakHour: argMax(hours),
    peakWeekday: argMax(weekdays),
    rhythm,
    models: topModels,
    linesSince: linesFirst.size ? Math.max(...linesFirst.values()) : null,
    cost: estimateCost([...models.values()]),
    tokenEquivalent: tokenEquivalent(sum(sourceStats, 'tokens')),
    topWords,
    subagents,
    fun: {
      polite,
      topCommand: topEntry(commands),
      busiestDay: busiest ? { time: busiest.time, prompts: busiest.prompts } : null,
      longestSession: longest ? { prompts: longest } : null,
      oneWordShare: wordPrompts ? oneWord / wordPrompts : 0,
      avgWords: wordPrompts ? Math.round((wordTotal / wordPrompts) * 10) / 10 : 0,
      topWord: topWords[0] ? { word: topWords[0][0], count: topWords[0][1] } : null,
    },
    warnings,
  };
  stats.persona = persona(stats);
  return stats;
}

const sum = (list, key) => list.reduce((n, item) => n + item[key], 0);
