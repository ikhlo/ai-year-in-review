import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isPolite, slashCommand, toMs, walk } from '../events.mjs';
import { promptWords } from '../words.mjs';

export const id = 'gemini-cli';
export const label = 'Gemini CLI';
export const surface = 'cli';

const SESSION_FILE = /^session-.*\.jsonl?$/;

/** Message text, whatever shape content has. Used transiently for flags only. */
function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(p => (typeof p === 'string' ? p : p?.text ?? '')).join(' ');
  return '';
}

/** Cached tokens are already inside input, so they are not added. */
function tokensOf(t) {
  if (!t || typeof t !== 'object') return undefined;
  const total = Number(t.total) || ['input', 'output', 'thoughts', 'tool'].reduce((s, k) => s + (Number(t[k]) || 0), 0);
  return total > 0 ? total : undefined;
}

/** Cached tokens are inside input; thoughts bill as output, tool tokens as input. Null when it does not add up to the total. */
function splitOf(t, tokens) {
  if (!t || typeof t !== 'object') return null;
  const n = k => Number(t[k]) || 0;
  const cacheRead = Math.min(n('cached'), n('input'));
  const split = { input: n('input') - cacheRead + n('tool'), output: n('output') + n('thoughts'), cacheRead, cacheWrite: 0 };
  return split.input + split.output + split.cacheRead === tokens ? split : null;
}

/** Whole-file JSON first, then line by line. Returns {sessionId, messages, broken}. */
function parseSession(text) {
  try {
    const doc = JSON.parse(text);
    if (Array.isArray(doc?.messages)) return { sessionId: doc.sessionId, messages: doc.messages, broken: 0 };
    return { messages: [doc], broken: 0 };
  } catch {}
  const out = { messages: [], broken: 0 };
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      out.sessionId ??= o?.sessionId;
      out.messages.push(o);
    } catch {
      out.broken++;
    }
  }
  return out;
}

export async function* read(ctx) {
  let warnedRead = false;
  for (const file of walk(join(ctx.home, '.gemini', 'tmp'), n => SESSION_FILE.test(n))) {
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      if (!warnedRead) ctx.warn('some Gemini CLI session files could not be read');
      warnedRead = true;
      continue;
    }
    const { sessionId, messages, broken } = parseSession(text);
    if (broken) ctx.warn('some Gemini CLI session lines were unreadable and skipped');
    const session = sessionId ?? basename(file);
    for (const m of messages) {
      const time = toMs(m?.timestamp);
      if (!Number.isFinite(time)) continue;
      if (m.type === 'user') {
        const body = textOf(m.content);
        const ev = { source: id, kind: 'prompt', time, session, ...promptWords(body) };
        if (isPolite(body)) ev.polite = true;
        const command = slashCommand(body);
        if (command) ev.command = command;
        yield ev;
      } else if (m.type === 'gemini') {
        const ev = { source: id, kind: 'reply', time, session };
        if (m.model) ev.model = m.model;
        const tokens = tokensOf(m.tokens);
        if (tokens) ev.tokens = tokens;
        const tokenSplit = tokens && splitOf(m.tokens, tokens);
        if (tokenSplit) ev.tokenSplit = tokenSplit;
        const tools = Array.isArray(m.toolCalls) ? m.toolCalls.map(c => c?.name).filter(Boolean) : [];
        if (tools.length) ev.tools = tools;
        yield ev;
      }
    }
  }
}
