// Turns AiEvent streams into the Stats object the slides render. 
import { yearRange } from './events.mjs';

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
 * @property {{name:string, count:number}[]} tools  Top 8 agent tools.
 * @property {number} subagents       Calls to subagent tools (Agent, Task).
 * @property {{polite:number, topCommand:{name:string,count:number}|null,
 *   busiestDay:{time:number, prompts:number}|null, longestSession:{prompts:number}|null}} fun
 * @property {string[]} warnings
 */

const DAY_MS = 864e5;
const SUBAGENT_TOOLS = new Set(['Agent', 'Task']);

// Each assistant names the same action differently; the slide compares actions, not vendors' tool ids.
const TOOL_ALIASES = {
  Bash: 'Shell', exec: 'Shell', shell: 'Shell', exec_command: 'Shell', run_shell_command: 'Shell', run_terminal_cmd: 'Shell',
  Read: 'Read', read_file: 'Read', Edit: 'Edit', MultiEdit: 'Edit', apply_patch: 'Edit', edit_file: 'Edit', replace: 'Edit',
  Write: 'Write', write_file: 'Write', Grep: 'Search', Glob: 'Search', grep_search: 'Search', search_file_content: 'Search',
  WebSearch: 'Web search', google_web_search: 'Web search', web_search: 'Web search', WebFetch: 'Web fetch', web_fetch: 'Web fetch',
  Agent: 'Subagent', Task: 'Subagent', js: 'JavaScript', node_repl: 'JavaScript',
};
// Plumbing calls that are not actions a person would recognise.
const HIDDEN_TOOLS = /^(mcp__|SubagentHandback$|ToolSearch$|TodoWrite$|TaskCreate$|TaskUpdate$|TaskList$|TaskGet$|TaskStop$|update_plan$|write_stdin$|ExitPlanMode$|EnterPlanMode$|AskUserQuestion$)/;

/** Canonical display name of a tool, or null when it should not be shown. */
export function toolName(raw) {
  if (HIDDEN_TOOLS.test(raw)) return null;
  return TOOL_ALIASES[raw] ?? raw;
}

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
 * @param {{year:number, now?:number, sources:{id:string,label:string,surface:string}[], warnings?:string[]}} options
 * @returns {Promise<Stats>}
 */
export async function summarize(events, { year, now = Date.now(), sources, warnings = [] }) {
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
  const tools = new Map();
  const commands = new Map();
  let polite = 0;
  let subagents = 0;
  let linesAdded = 0;
  let linesRemoved = 0;

  for await (const e of events) {
    if (!(e.time >= start && e.time <= through)) continue;
    const src = perSource.get(e.source);
    if (!src) continue;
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
      weekdays[(d.getDay() + 6) % 7]++;
      const key = dayNumber(d);
      const day = days.get(key) ?? { time: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), prompts: 0 };
      day.prompts++;
      days.set(key, day);
      if (e.session) sessionPrompts.set(e.session, (sessionPrompts.get(e.session) ?? 0) + 1);
      if (e.polite) polite++;
      if (e.command) commands.set(e.command, (commands.get(e.command) ?? 0) + 1);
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
        const m = models.get(e.model) ?? { model: e.model, vendor: vendorOf(e.model), replies: 0, tokens: 0 };
        if (e.kind === 'reply') m.replies++;
        m.tokens += e.tokens ?? 0;
        models.set(e.model, m);
      }
    }
    if (e.tools) {
      src.has.add('tools');
      for (const raw of e.tools) {
        if (SUBAGENT_TOOLS.has(raw)) subagents++;
        const name = toolName(raw);
        if (name) tools.set(name, (tools.get(name) ?? 0) + 1);
      }
    }
    if (e.linesAdded != null || e.linesRemoved != null) {
      src.has.add('lines');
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

  return {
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
    },
    sources: sourceStats,
    hours,
    weekdays,
    peakHour: argMax(hours),
    peakWeekday: argMax(weekdays),
    rhythm,
    models: topModels,
    tools: [...tools].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 8),
    subagents,
    fun: {
      polite,
      topCommand: topEntry(commands),
      busiestDay: busiest ? { time: busiest.time, prompts: busiest.prompts } : null,
      longestSession: longest ? { prompts: longest } : null,
    },
    warnings,
  };
}

const sum = (list, key) => list.reduce((n, item) => n + item[key], 0);
