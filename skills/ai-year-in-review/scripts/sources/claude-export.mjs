// Claude.ai "Export data" archive: conversations.json with chat_messages arrays.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOO_LARGE_MESSAGE, isPolite, isTooLong, toMs } from '../events.mjs';
import { promptWords } from '../words.mjs';

export const id = 'claude-ai';
export const label = 'Claude (web & app)';
export const surface = 'web';

const TOO_LARGE = Symbol('too large');

/** @returns {unknown[]|null|typeof TOO_LARGE} */
function load(dir) {
  try {
    const data = JSON.parse(readFileSync(join(dir, 'conversations.json'), 'utf8'));
    return Array.isArray(data) ? data : null;
  } catch (error) {
    return isTooLong(error) ? TOO_LARGE : null;
  }
}

export function matches(dir) {
  const data = load(dir);
  if (data === TOO_LARGE) return true;
  const first = data?.[0];
  return Boolean(first && typeof first === 'object' && 'chat_messages' in first);
}

const textOf = m => m.text || (Array.isArray(m.content) ? m.content.map(c => c?.text ?? '').join(' ') : '');

export async function* read(ctx) {
  const conversations = load(ctx.dir);
  if (conversations === TOO_LARGE) {
    ctx.warn(TOO_LARGE_MESSAGE);
    return;
  }
  if (!conversations) {
    ctx.warn('The Claude conversations file could not be read');
    return;
  }
  let skipped = 0;
  for (const [i, convo] of conversations.entries()) {
    const session = String(convo?.uuid ?? i);
    for (const m of convo?.chat_messages ?? []) {
      const time = toMs(m?.created_at);
      if (!Number.isFinite(time)) {
        skipped++;
        continue;
      }
      if (m.sender === 'human') yield { source: id, kind: 'prompt', time, polite: isPolite(textOf(m)), session, ...promptWords(textOf(m)) };
      else if (m.sender === 'assistant') yield { source: id, kind: 'reply', time, session };
    }
  }
  if (skipped) ctx.warn(`${skipped} Claude message(s) without a valid date were skipped`);
}
