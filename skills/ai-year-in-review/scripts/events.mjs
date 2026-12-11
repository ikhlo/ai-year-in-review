// Shared contract between sources and stats. Every source yields AiEvent objects and nothing else.
import { createReadStream, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { PassThrough, pipeline } from 'node:stream';
import * as zlib from 'node:zlib';

/**
 * @typedef {'prompt'|'reply'|'session'|'usage'|'command'} EventKind
 *
 * @typedef {object} AiEvent
 * @property {string} source        Source id, e.g. 'claude-code'.
 * @property {EventKind} kind       'prompt' = one message typed by the person, 'reply' = one model response,
 *                                  'session' = a conversation seen only as a whole (no per-message data),
 *                                  'usage' = tokens/model only, not a reply; used for back-filled aggregates,
 *                                  'command' = a built-in slash command (e.g. /rewind): counted for the go-to command only,
 *                                  never as a prompt. Carries just `source`, `time` and `command`.
 * @property {number} time          Epoch milliseconds.
 * @property {string} [model]       Model id as logged, e.g. 'claude-opus-5', 'gpt-6.2-sol'.
 * @property {number} [tokens]      Total tokens of one reply (input + output + cache), already deduplicated.
 * @property {{input:number,output:number,cacheRead:number,cacheWrite:number}} [tokenSplit] On reply/usage events; sums to `tokens`.
 * @property {string[]} [tools]     Agent tool names called by one reply, e.g. ['Bash', 'Edit'].
 * @property {number} [linesAdded]
 * @property {number} [linesRemoved]
 * @property {string} [command]     Slash command name typed by the person, e.g. '/review'. Never free text.
 * @property {boolean} [polite]     The prompt said please/thanks/merci. The text itself is never kept.
 * @property {number} [words]       Word count of a prompt. The text itself is never kept.
 * @property {boolean} [oneWord]    The prompt was a single word.
 * @property {string[]} [terms]     Content words of a prompt (stop words removed). In memory only, never written to disk.
 * @property {string} [project]     12-hex hash of the working folder relative to home (see projectId). Never a path.
 * @property {string} [session]     Opaque session id, used for "longest session" only. Never shown.
 *
 * @typedef {object} SourceContext
 * @property {number} year
 * @property {string} home          The person's home directory (overridable in tests).
 * @property {NodeJS.ProcessEnv} env
 * @property {(message: string) => void} warn  Report a non-fatal problem. Never throw for bad data.
 *
 * A local source module exports:
 *   id: string, label: string, surface: 'cli'|'ide'|'desktop'|'web',
 *   read(ctx: SourceContext): AsyncIterable<AiEvent>   // yields nothing when the tool is absent
 * An import source module (web exports) additionally exports:
 *   matches(dir: string): boolean                     // true when the extracted export belongs to it
 *   and read() receives ctx.dir: the extracted export folder.
 */

const POLITE = /\b(please|pls|thanks|thank you|thx|merci|s'il te pla[iî]t|stp|svp|danke|gracias|por favor)\b/i;

/** Built-in commands that are pure plumbing: never the go-to command, never emitted as 'command' events. */
export const PLUMBING_COMMANDS = new Set(`/exit /quit /login /logout /help /status /doctor /config /usage /cost /upgrade
  /rate-limit-options /terminal-setup /bug /feedback /privacy-settings /release-notes /export`.split(/\s+/));

/** @param {string} text */
export const isPolite = text => POLITE.test(text);

/** Returns '/name' when the prompt is a slash command, else undefined. Never returns arguments. */
export function slashCommand(text) {
  const match = /^\/([a-z][\w:-]{0,40})(?:\s|$)/i.exec(text.trim());
  return match ? '/' + match[1].toLowerCase() : undefined;
}

/** 12-hex hash of a folder relative to home, so the same project matches across machines. Never returns the path. */
export function projectId(path, home) {
  if (typeof path !== 'string') return undefined;
  const trim = p => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const full = trim(path);
  const base = trim(home ?? '');
  const rel = base && (full === base || full.startsWith(base + '/')) ? full.slice(base.length) : full;
  const key = rel.replace(/^\/+/, '');
  return key ? createHash('sha256').update(key).digest('hex').slice(0, 12) : undefined;
}

/** Counts lines the way a diff would: '' is 0 lines, 'a' is 1, 'a\n' is 1. */
export function countLines(text) {
  if (typeof text !== 'string' || !text) return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

export const TOO_LARGE_MESSAGE = 'export file too large to read (over ~500 MB)';

/** True when a string was too long for V8 (readFileSync 'utf8' on a file of roughly 512 MB or more). */
export const isTooLong = error => error instanceof RangeError || error?.code === 'ERR_STRING_TOO_LONG';

/** Parses timestamps given as ISO strings, epoch seconds or epoch milliseconds. NaN when unusable. */
export function toMs(value) {
  if (value == null || value === '') return NaN;
  if (typeof value === 'string' && !/^\d+(\.\d+)?$/.test(value)) return Date.parse(value);
  const n = Number(value);
  return n < 1e11 ? n * 1000 : n;
}

/**
 * Yields parsed JSON objects from a JSONL file, skipping (and counting) broken lines.
 * Splits on '\n' only (readline would also split on U+2028/U+2029, which are legal inside JSON strings).
 * Read and decompression errors reject the iteration.
 */
export async function* readJsonl(path, warn) {
  const streams = [createReadStream(path)];
  if (path.endsWith('.gz')) streams.push(zlib.createGunzip());
  if (path.endsWith('.zst')) {
    if (typeof zlib.createZstdDecompress !== 'function') {
      warn?.('zstd needs Node 22.15+');
      return;
    }
    streams.push(zlib.createZstdDecompress());
  }
  const sink = new PassThrough();
  sink.setEncoding('utf8');
  pipeline(...streams, sink, () => {});
  let broken = 0;
  const parse = line => {
    if (!line.trim()) return [];
    try {
      return [JSON.parse(line)];
    } catch {
      broken++;
      return [];
    }
  };
  let rest = '';
  for await (const chunk of sink) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop();
    for (const line of lines) yield* parse(line);
  }
  yield* parse(rest);
  if (broken && warn) warn(`${broken} unreadable line(s) skipped in a ${path.split('.').pop()} file`);
}

/** Recursively lists files under dir whose name matches test. Missing dir yields nothing. */
export function* walk(dir, test) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path, test);
    else if (test(entry.name)) yield path;
  }
}

/** Epoch ms range [start, end) of a calendar year in local time. */
export function yearRange(year) {
  return { start: new Date(year, 0, 1).getTime(), end: new Date(year + 1, 0, 1).getTime() };
}
