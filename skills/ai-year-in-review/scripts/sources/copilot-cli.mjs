// EXPERIMENTAL: written from public parser code and docs (event names user.message, assistant.message,
// session.model_change) and fixtures only; never run against a real install.
// Reads ~/.copilot/session-state/<id>/events.jsonl (and the older <id>.jsonl) plus history-session-state/*.json.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isPolite, slashCommand, toMs } from '../events.mjs';
import { promptWords } from '../words.mjs';

export const id = 'copilot-cli';
export const label = 'Copilot CLI';
export const surface = 'cli';

const home = ctx => ctx.env.COPILOT_HOME || join(ctx.home, '.copilot');

function* sessionFiles(root) {
  const state = join(root, 'session-state');
  if (existsSync(state)) {
    for (const entry of readdirSync(state, { withFileTypes: true })) {
      if (entry.isDirectory() && existsSync(join(state, entry.name, 'events.jsonl'))) yield join(state, entry.name, 'events.jsonl');
      else if (entry.isFile() && entry.name.endsWith('.jsonl')) yield join(state, entry.name);
    }
  }
  const old = join(root, 'history-session-state');
  if (existsSync(old)) for (const name of readdirSync(old)) if (name.endsWith('.json')) yield join(old, name);
}

/** Events of a file: JSONL lines, or the entries of an older whole-file JSON document. */
function parseFile(text, file) {
  if (file.endsWith('.json')) {
    try {
      const doc = JSON.parse(text);
      const list = [doc?.timeline, doc?.events, doc?.messages, doc?.chatMessages, doc].find(Array.isArray);
      return { items: list ?? [], broken: list ? 0 : 1 };
    } catch {
      return { items: [], broken: 1 };
    }
  }
  const items = [];
  let broken = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      items.push(JSON.parse(line));
    } catch {
      broken++;
    }
  }
  return { items, broken };
}

const roleOf = e => {
  const t = String(e?.type ?? e?.role ?? '');
  if (t === 'user.message' || t === 'user') return 'user';
  if (t === 'assistant.message' || t === 'assistant' || t === 'copilot') return 'assistant';
  return undefined;
};

function* fileEvents(items, session) {
  let model;
  for (const e of items) {
    const data = e?.data ?? e;
    if (e?.type === 'session.start') model = data?.selectedModel ?? model;
    if (e?.type === 'session.model_change') model = data?.newModel ?? model;
    const role = roleOf(e);
    const time = toMs(e?.timestamp ?? data?.timestamp);
    if (!role || !Number.isFinite(time)) continue;
    if (role === 'user') {
      const body = typeof data?.content === 'string' ? data.content : '';
      const ev = { source: id, kind: 'prompt', time, session, ...promptWords(body) };
      if (isPolite(body)) ev.polite = true;
      const command = slashCommand(body);
      if (command) ev.command = command;
      yield ev;
      continue;
    }
    const ev = { source: id, kind: 'reply', time, session };
    const m = typeof data?.model === 'string' && data.model ? data.model : model;
    if (m) ev.model = m;
    const tokens = Number(data?.outputTokens) || 0; // input tokens are not logged per message
    if (tokens > 0) ev.tokens = tokens;
    const tools = Array.isArray(data?.toolRequests) ? data.toolRequests.map(r => r?.name).filter(Boolean) : [];
    if (tools.length) ev.tools = tools;
    yield ev;
  }
}

export async function* read(ctx) {
  let warnedRead = false;
  for (const file of sessionFiles(home(ctx))) {
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      if (!warnedRead) ctx.warn('some Copilot CLI session files could not be read');
      warnedRead = true;
      continue;
    }
    const { items, broken } = parseFile(text, file);
    if (broken) ctx.warn('some Copilot CLI session data was unreadable and skipped');
    const name = basename(file, '.jsonl').replace(/\.json$/, '');
    yield* fileEvents(items, name === 'events' ? basename(join(file, '..')) : name);
  }
}
