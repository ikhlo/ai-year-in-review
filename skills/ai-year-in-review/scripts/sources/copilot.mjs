import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isPolite, slashCommand, toMs } from '../events.mjs';
import { promptWords } from '../words.mjs';

export const id = 'copilot';
export const label = 'Copilot (VS Code)';
export const surface = 'ide';

const EDITORS = ['Code', 'Code - Insiders', 'VSCodium'];
const SESSION_FILE = /\.jsonl?$/;

/** Per-OS application data dir, rooted at ctx.home so tests work anywhere. */
function appDataDir(ctx) {
  if (process.platform === 'darwin') return join(ctx.home, 'Library', 'Application Support');
  if (process.platform === 'win32') return ctx.env.APPDATA ?? join(ctx.home, 'AppData', 'Roaming');
  return join(ctx.home, '.config');
}

function* sessionFiles(ctx) {
  for (const editor of EDITORS) {
    const user = join(appDataDir(ctx), editor, 'User');
    const dirs = [join(user, 'globalStorage', 'emptyWindowChatSessions')];
    const ws = join(user, 'workspaceStorage');
    if (existsSync(ws)) for (const w of readdirSync(ws)) dirs.push(join(ws, w, 'chatSessions'));
    for (const dir of dirs) {
      if (!existsSync(dir)) continue;
      for (const name of readdirSync(dir)) if (SESSION_FILE.test(name)) yield join(dir, name);
    }
  }
}

/**
 * Returns the request list of a session file: a plain JSON document, or an event-sourced JSONL
 * (kind 0 = snapshot, kind 2 = appended requests, kind 1 = patch such as a late response).
 * @returns {{requests: object[], broken: number}}
 */
function parseSession(text) {
  try {
    const doc = JSON.parse(text);
    if (Array.isArray(doc?.requests)) return { requests: doc.requests, broken: 0 };
  } catch {}
  const requests = [];
  let broken = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      broken++;
      continue;
    }
    const v = o?.v ?? o;
    const path = Array.isArray(o?.k) ? o.k : [];
    if (Array.isArray(v?.requests)) requests.splice(0, requests.length, ...v.requests);
    else if (path[0] === 'requests' && path.length === 1 && Array.isArray(v)) requests.push(...v);
    else if (path[0] === 'requests' && path[2] === 'response' && requests[path[1]]) requests[path[1]].response = v;
  }
  return { requests, broken };
}

function textOf(message) {
  if (typeof message === 'string') return message;
  return typeof message?.text === 'string' ? message.text : '';
}

const hasResponse = r => (Array.isArray(r) ? r.length > 0 : Boolean(r));

export async function* read(ctx) {
  let warnedRead = false;
  for (const file of sessionFiles(ctx)) {
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      if (!warnedRead) ctx.warn('some Copilot chat files could not be read');
      warnedRead = true;
      continue;
    }
    const { requests, broken } = parseSession(text);
    if (broken) ctx.warn('some Copilot chat lines were unreadable and skipped');
    const seen = new Set();
    for (const [i, r] of requests.entries()) {
      const time = toMs(r?.timestamp);
      if (!Number.isFinite(time)) continue;
      const session = file;
      const key = r.requestId ?? i;
      if (seen.has(key)) continue;
      seen.add(key);
      const body = textOf(r.message);
      const prompt = { source: id, kind: 'prompt', time, session, ...promptWords(body) };
      if (isPolite(body)) prompt.polite = true;
      const command = slashCommand(body);
      if (command) prompt.command = command;
      yield prompt;
      if (!hasResponse(r.response)) continue;
      const reply = { source: id, kind: 'reply', time, session };
      if (typeof r.modelId === 'string' && r.modelId) reply.model = r.modelId.replace(/^copilot\//, '');
      yield reply;
    }
  }
}
