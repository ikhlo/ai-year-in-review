// ChatGPT "Export data" archive: conversations.json (or conversations-NNN.json shards), a tree per conversation.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOO_LARGE_MESSAGE, isPolite, isTooLong, toMs } from '../events.mjs';
import { promptWords } from '../words.mjs';

export const id = 'chatgpt';
export const label = 'ChatGPT';
export const surface = 'web';

const TOO_LARGE = Symbol('too large');
const SHARD = /^conversations(-\d+)?\.json$/;

/** Finds conversation files up to 3 folders deep. */
function findFiles(dir, depth = 0) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = entries.filter(e => e.isFile() && SHARD.test(e.name)).map(e => join(dir, e.name));
  if (depth >= 3) return files;
  return files.concat(entries.filter(e => e.isDirectory()).flatMap(e => findFiles(join(dir, e.name), depth + 1)));
}

/** @returns {unknown[]|null|typeof TOO_LARGE} parsed array, null when unreadable, TOO_LARGE past the string limit. */
function load(path) {
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(data) ? data : null;
  } catch (error) {
    return isTooLong(error) ? TOO_LARGE : null;
  }
}

export function matches(dir) {
  return findFiles(dir).some(file => {
    const data = load(file);
    if (data === TOO_LARGE) return true;
    const first = data?.[0];
    return Boolean(first && typeof first === 'object' && 'mapping' in first);
  });
}

/** Messages on the active branch, oldest first (current_node walked up through parents). */
function activeBranch(convo) {
  const mapping = convo.mapping ?? {};
  const nodes = [];
  const seen = new Set();
  for (let key = convo.current_node; key && mapping[key] && !seen.has(key); key = mapping[key].parent) {
    seen.add(key);
    if (mapping[key].message) nodes.push(mapping[key].message);
  }
  return nodes.reverse();
}

const partsText = msg => (msg.content?.parts ?? []).filter(p => typeof p === 'string').join(' ');

export async function* read(ctx) {
  let bad = false;
  for (const file of findFiles(ctx.dir)) {
    const conversations = load(file);
    if (conversations === TOO_LARGE) {
      ctx.warn(TOO_LARGE_MESSAGE);
      continue;
    }
    if (!conversations) {
      bad = true;
      continue;
    }
    for (const [i, convo] of conversations.entries()) {
      const session = String(convo?.id ?? convo?.conversation_id ?? i);
      for (const msg of activeBranch(convo ?? {})) {
        const role = msg.author?.role;
        if (role !== 'user' && role !== 'assistant') continue;
        if (msg.metadata?.is_visually_hidden_from_conversation) continue;
        const time = [toMs(msg.create_time), toMs(convo.create_time)].find(Number.isFinite);
        if (time === undefined) continue;
        if (role === 'user') yield { source: id, kind: 'prompt', time, polite: isPolite(partsText(msg)), session, ...promptWords(partsText(msg)) };
        else yield { source: id, kind: 'reply', time, model: msg.metadata?.model_slug, session };
      }
    }
  }
  if (bad) ctx.warn('A ChatGPT conversations file could not be read and was skipped');
}
