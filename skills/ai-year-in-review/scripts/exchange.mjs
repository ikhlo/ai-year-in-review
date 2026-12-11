// Export a scan to a file and merge such files from other computers. Only AiEvent fields are ever written.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { yearRange } from './events.mjs';

export const FORMAT = 'ai-year-in-review/events';
export const VERSION = 2;
const TOP_WORDS = 50;
const WORD = /^[\p{L}\p{N}'’-]{1,30}$/u;
const MAX_COUNT = 1e9;
const KINDS = new Set(['prompt', 'reply', 'session', 'usage', 'command']);
const DAY_MS = 864e5;

/** Opaque, stable session id: raw ids can embed file paths, so only a salted hash leaves the machine. */
const opaque = (host, source, session) =>
  createHash('sha256').update(`${host}\0${source}\0${session}`).digest('hex').slice(0, 12);

/** Copies only the known AiEvent fields; `session` is the already-opaque id to attach. Undefined when unusable. */
function cleanEvent(e, session) {
  if (!e || typeof e.source !== 'string' || !KINDS.has(e.kind) || !Number.isFinite(e.time)) return undefined;
  const out = { source: e.source, kind: e.kind, time: e.time };
  for (const key of ['model', 'command']) if (typeof e[key] === 'string') out[key] = e[key].slice(0, 64);
  for (const key of ['tokens', 'linesAdded', 'linesRemoved']) if (Number.isFinite(e[key])) out[key] = e[key];
  if (Array.isArray(e.tools)) out.tools = e.tools.filter(t => typeof t === 'string');
  if (e.polite === true) out.polite = true;
  if (Number.isFinite(e.words)) out.words = e.words;
  if (typeof e.oneWord === 'boolean') out.oneWord = e.oneWord;
  if (typeof e.project === 'string' && /^[0-9a-f]{12}$/.test(e.project)) out.project = e.project; // already opaque
  const split = e.tokenSplit;
  if (split && ['input', 'output', 'cacheRead', 'cacheWrite'].every(k => Number.isFinite(split[k]))) {
    out.tokenSplit = { input: split.input, output: split.output, cacheRead: split.cacheRead, cacheWrite: split.cacheWrite };
  }
  if (session) out.session = session;
  return out;
}

/**
 * @param {{year:number, label:string, sources:{id:string,label:string,surface:string}[], events:object[]}} input
 * @returns the document to write: events limited to the year (plus a day of slack for time zones).
 */
export function buildExport({ year, label, sources, events, extraWords = [] }) {
  const { start, end } = yearRange(year);
  const used = new Set();
  const clean = [];
  const counts = new Map();
  for (const [w, n] of extraWords) counts.set(w, (counts.get(w) ?? 0) + n);
  for (const e of events) {
    if (!(e.time >= start - DAY_MS && e.time <= end + DAY_MS)) continue;
    const c = cleanEvent(e, e.session != null ? opaque(label, e.source, String(e.session)) : undefined);
    if (!c) continue;
    used.add(c.source);
    for (const t of Array.isArray(e.terms) ? e.terms : []) if (typeof t === 'string') counts.set(t, (counts.get(t) ?? 0) + 1);
    clean.push(c);
  }
  return {
    format: FORMAT, version: VERSION, year, host: String(label).slice(0, 40),
    sources: sources.filter(s => used.has(s.id)).map(({ id, label: l, surface }) => ({ id, label: l, surface })),
    events: clean,
    topWords: [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP_WORDS),
  };
}

/** Reads and validates one exported file. Throws an Error with a plain message when it is not usable. */
export function loadExport(file, year) {
  let doc;
  try {
    doc = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read ${file} as an export (${error.code ?? 'not valid JSON'}).`);
  }
  if (doc?.format !== FORMAT) throw new Error(`${file} is not an ai-year-in-review export.`);
  if (doc.version !== 1 && doc.version !== VERSION) throw new Error(`${file} has export version ${doc.version}; this tool reads versions 1 and ${VERSION}. Update both computers.`);
  if (doc.year !== year) throw new Error(`${file} is for ${doc.year}, but you asked for ${year}. Use --year ${doc.year}.`);
  if (!Array.isArray(doc.events) || !Array.isArray(doc.sources)) throw new Error(`${file} is damaged (no events list).`);
  const events = doc.events.map(e => cleanEvent(e, typeof e?.session === 'string' ? e.session : undefined)).filter(Boolean);
  const topWords = Array.isArray(doc.topWords)
    ? doc.topWords
      .filter(w => Array.isArray(w) && typeof w[0] === 'string' && WORD.test(w[0]) && Number.isFinite(w[1]) && w[1] >= 0)
      .slice(0, TOP_WORDS).map(([word, n]) => [word, Math.min(n, MAX_COUNT)])
    : [];
  return { host: String(doc.host ?? 'laptop').slice(0, 40), sources: doc.sources.filter(s => s && typeof s.id === 'string').map(s => ({ ...s, label: String(s.label ?? s.id).slice(0, 40) })), events, topWords };
}
