// Google Takeout "My Activity" for Gemini Apps: one prompt per activity item, no replies.
import { readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { isPolite, toMs, walk } from '../events.mjs';
import { promptWords } from '../words.mjs';

export const id = 'gemini-web';
export const label = 'Gemini (web)';
export const surface = 'web';

const isGemini = s => typeof s === 'string' && /gemini/i.test(s);
const itemIsGemini = item => isGemini(item?.header) || (item?.products ?? []).some(isGemini);

/** @returns {any[]|null} */
function load(path) {
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

const activityFiles = dir => walk(dir, name => name === 'MyActivity.json');

export function matches(dir) {
  for (const file of activityFiles(dir)) {
    if (isGemini(basename(dirname(file)))) return true;
    if (load(file)?.some(itemIsGemini)) return true;
  }
  return false;
}

export async function* read(ctx) {
  let bad = false;
  for (const file of activityFiles(ctx.dir)) {
    const items = load(file);
    if (!items) {
      bad = true;
      continue;
    }
    const folderIsGemini = isGemini(basename(dirname(file)));
    for (const item of items) {
      if (!folderIsGemini && !itemIsGemini(item)) continue;
      const time = toMs(item?.time);
      if (!Number.isFinite(time)) continue;
      // Titles are "Prompted <text>"; the prefix is not typed by the user.
      const text = String(item.title ?? '').replace(/^Prompted\s+/, '');
      yield { source: id, kind: 'prompt', time, polite: isPolite(text), ...promptWords(text) };
    }
  }
  if (bad) ctx.warn('A Gemini activity file could not be read and was skipped');
}
