// EXPERIMENTAL: written from the sst/opencode source and fixtures only; never run against a real install.
// Two layouts: legacy JSON under storage/, and opencode.db (tables session/message/part with a JSON `data` column).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isPolite, slashCommand, toMs } from '../events.mjs';
import { promptWords } from '../words.mjs';

export const id = 'opencode';
export const label = 'OpenCode';
export const surface = 'cli';

const dataDir = ctx => join(ctx.env.XDG_DATA_HOME || join(ctx.home, '.local', 'share'), 'opencode');

/** Folds one part into the per-message summary. Prompt text is kept in memory only, to count words; never written. */
function foldPart(part, acc, role) {
  if (part?.type === 'tool' && typeof part.tool === 'string') acc.tools.push(part.tool);
  else if (part?.type === 'text' && typeof part.text === 'string' && !part.synthetic) {
    if (role === 'user') acc.text.push(part.text);
    if (isPolite(part.text)) acc.polite = true;
    acc.command ??= slashCommand(part.text);
  }
}

const newParts = () => ({ tools: [], polite: false, command: undefined, text: [] });

function tokensOf(t) {
  if (!t || typeof t !== 'object') return 0;
  const n = v => Number(v) || 0;
  return n(t.input) + n(t.output) + n(t.reasoning) + n(t.cache?.read) + n(t.cache?.write);
}

/** Reasoning tokens are billed as output. */
function splitOf(t) {
  const n = v => Number(v) || 0;
  return { input: n(t.input), output: n(t.output) + n(t.reasoning), cacheRead: n(t.cache?.read), cacheWrite: n(t.cache?.write) };
}

/** One message plus its parts become at most one event. Returns undefined for unusable messages. */
function toEvent(info, session, parts) {
  const time = toMs(info?.time?.created);
  if (!Number.isFinite(time)) return undefined;
  if (info.role === 'user') {
    const ev = { source: id, kind: 'prompt', time, session, ...promptWords(parts.text.join('\n')) };
    if (parts.polite) ev.polite = true;
    if (parts.command) ev.command = parts.command;
    return ev;
  }
  if (info.role === 'assistant') {
    const ev = { source: id, kind: 'reply', time, session };
    if (info.modelID) ev.model = info.modelID;
    const tokens = tokensOf(info.tokens);
    if (tokens > 0) {
      ev.tokens = tokens;
      ev.tokenSplit = splitOf(info.tokens);
    }
    if (parts.tools.length) ev.tools = parts.tools;
    return ev;
  }
  return undefined;
}

const jsonFiles = dir => (existsSync(dir) ? readdirSync(dir).filter(n => n.endsWith('.json')).map(n => join(dir, n)) : []);

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

function* legacyEvents(root, ctx, seen) {
  const messages = join(root, 'storage', 'message');
  if (!existsSync(messages)) return;
  let broken = 0;
  for (const sessionId of readdirSync(messages)) {
    for (const file of jsonFiles(join(messages, sessionId))) {
      const info = readJson(file);
      if (!info) {
        broken++;
        continue;
      }
      if (seen.has(info.id)) continue;
      const parts = newParts();
      for (const partFile of jsonFiles(join(root, 'storage', 'part', String(info.id)))) foldPart(readJson(partFile), parts, info.role);
      const ev = toEvent(info, sessionId, parts);
      if (!ev) continue;
      seen.add(info.id);
      yield ev;
    }
  }
  if (broken) ctx.warn('some OpenCode session files were unreadable and skipped');
}

const parse = value => {
  try {
    const o = JSON.parse(value);
    return o && typeof o === 'object' ? o : undefined;
  } catch {
    return undefined;
  }
};

function* dbEvents(db, ctx, seen) {
  const columns = table => db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(r => r.name));
  const ok = tables.has('message') && tables.has('part')
    && ['id', 'session_id', 'data'].every(c => columns('message').includes(c))
    && ['message_id', 'data'].every(c => columns('part').includes(c));
  if (!ok) {
    ctx.warn('OpenCode database layout not recognised; skipped');
    return;
  }
  const roles = new Map();
  for (const row of db.prepare('SELECT id, data FROM message').iterate()) roles.set(row.id, parse(row.data)?.role);
  const parts = new Map();
  for (const row of db.prepare('SELECT message_id, data FROM part').iterate()) {
    const acc = parts.get(row.message_id) ?? newParts();
    foldPart(parse(row.data), acc, roles.get(row.message_id));
    parts.set(row.message_id, acc);
  }
  const timeColumn = columns('message').includes('time_created') ? ', time_created' : '';
  for (const row of db.prepare(`SELECT id, session_id, data${timeColumn} FROM message`).iterate()) {
    const info = parse(row.data);
    if (!info || seen.has(row.id)) continue;
    info.time = { created: info.time?.created ?? row.time_created };
    const ev = toEvent(info, row.session_id, parts.get(row.id) ?? newParts());
    if (!ev) continue;
    seen.add(row.id);
    yield ev;
  }
}

export async function* read(ctx) {
  const root = dataDir(ctx);
  const seen = new Set(); // a migrated install keeps storage/ next to opencode.db
  const file = join(root, 'opencode.db');
  if (existsSync(file)) {
    let DatabaseSync;
    try {
      ({ DatabaseSync } = await import('node:sqlite'));
    } catch {
      ctx.warn('OpenCode history needs Node 22.5 or newer (node:sqlite); database skipped');
    }
    if (DatabaseSync) {
      let db;
      try {
        db = new DatabaseSync(file, { readOnly: true });
        yield* dbEvents(db, ctx, seen);
      } catch {
        ctx.warn('OpenCode database could not be read; skipped');
      } finally {
        try { db?.close(); } catch {}
      }
    }
  }
  yield* legacyEvents(root, ctx, seen);
}
