import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { isPolite, slashCommand, toMs } from '../events.mjs';
import { promptWords } from '../words.mjs';

export const id = 'cursor';
export const label = 'Cursor';
export const surface = 'ide';

/** Per-OS application data dir, rooted at ctx.home so tests work anywhere. */
function appDataDir(ctx) {
  if (process.platform === 'darwin') return join(ctx.home, 'Library', 'Application Support');
  if (process.platform === 'win32') return ctx.env.APPDATA ?? join(ctx.home, 'AppData', 'Roaming');
  return join(ctx.home, '.config');
}

function parse(value) {
  try {
    const o = JSON.parse(typeof value === 'string' ? value : Buffer.from(value).toString('utf8'));
    return o && typeof o === 'object' ? o : undefined;
  } catch {
    return undefined;
  }
}

function userEvent(text, time, session) {
  const t = typeof text === 'string' ? text : '';
  const ev = { source: id, kind: 'prompt', time, session, ...promptWords(t) };
  if (isPolite(t)) ev.polite = true;
  const command = slashCommand(t);
  if (command) ev.command = command;
  return ev;
}

function replyEvent(time, session, model, tokens) {
  const ev = { source: id, kind: 'reply', time, session };
  if (model) ev.model = model;
  if (tokens > 0) ev.tokens = tokens;
  return ev;
}

function bubbleTokens(tc) {
  return (Number(tc?.inputTokens) || 0) + (Number(tc?.outputTokens) || 0);
}

function* legacyEvents(db, ctx) {
  let row;
  try {
    row = db.prepare("SELECT value FROM ItemTable WHERE key = 'workbench.panel.aichat.view.aichat.chatdata'").get();
  } catch {
    return; // no ItemTable: nothing legacy to read
  }
  const data = row && parse(row.value);
  for (const [i, tab] of (Array.isArray(data?.tabs) ? data.tabs : []).entries()) {
    for (const b of Array.isArray(tab?.bubbles) ? tab.bubbles : []) {
      const time = toMs(b?.timestamp ?? b?.createdAt ?? tab.lastSendTime);
      if (!Number.isFinite(time)) continue;
      if (b.type === 'user') yield userEvent(b.text, time, `legacy:${tab.tabId ?? i}`);
      else if (b.type === 'ai') yield replyEvent(time, `legacy:${tab.tabId ?? i}`, b.modelType, 0);
    }
  }
}

function* diskKvEvents(db) {
  const composers = new Map();
  try {
    for (const row of db.prepare("SELECT key, value FROM cursorDiskKV WHERE key LIKE 'composerData:%'").iterate()) {
      const c = parse(row.value);
      if (c) composers.set(String(row.key).slice('composerData:'.length), c);
    }
    for (const row of db.prepare("SELECT key, value FROM cursorDiskKV WHERE key LIKE 'bubbleId:%'").iterate()) {
      const b = parse(row.value);
      if (!b) continue;
      const composerId = String(row.key).split(':')[1];
      const composer = composers.get(composerId);
      const time = [b.createdAt, b.timingInfo?.clientStartTime, composer?.createdAt].map(toMs).find(Number.isFinite);
      if (time === undefined) continue;
      if (b.type === 1) yield userEvent(b.text, time, composerId);
      else if (b.type === 2) {
        const model = b.modelInfo?.modelName || composer?.modelConfig?.modelName;
        yield replyEvent(time, composerId, model, bubbleTokens(b.tokenCount));
      }
    }
  } catch (err) {
    if (!/no such table/i.test(String(err?.message))) throw err; // old builds only have the legacy table
  }
}

export async function* read(ctx) {
  const file = join(appDataDir(ctx), 'Cursor', 'User', 'globalStorage', 'state.vscdb');
  if (!existsSync(file)) return;
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    ctx.warn('Cursor history needs Node 22.5 or newer (node:sqlite); skipped');
    return;
  }
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    yield* diskKvEvents(db);
    yield* legacyEvents(db, ctx);
  } catch {
    ctx.warn('Cursor database could not be read; skipped');
  } finally {
    try { db?.close(); } catch {}
  }
}
