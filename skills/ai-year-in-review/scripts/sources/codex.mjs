// Codex CLI: rollout files hold prompts, token_count events, tool calls and patches. Text is never kept.
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { isPolite, projectId, readJsonl, slashCommand, toMs, walk } from '../events.mjs';
import { promptWords } from '../words.mjs';

export const id = 'codex';
export const label = 'Codex';
export const surface = 'cli';

const SOURCE = id;
const INJECTED = /^\s*(<environment_context|<user_instructions|<permissions|<turn_aborted|<collaboration_mode|<skill|<user_shell_command|# AGENTS\.md|<INSTRUCTIONS)/i;

const sha = text => createHash('sha1').update(text).digest('hex');

/** Counts '+'/'-' body lines of every apply_patch block found in a tool-call input. */
export function patchLines(input) {
  const out = { added: 0, removed: 0 };
  if (typeof input !== 'string' || !input.includes('*** Begin Patch')) return out;
  for (const line of input.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) out.added++;
    else if (line.startsWith('-') && !line.startsWith('---')) out.removed++;
  }
  return out;
}

/**
 * Codex counts cached tokens inside input_tokens and reasoning inside output_tokens (verified on real rollouts:
 * total_tokens = input_tokens + output_tokens). Returns undefined when the numbers do not add up to `tokens`.
 */
function tokenSplit(u, tokens) {
  const { input_tokens: input, output_tokens: output } = u ?? {};
  const cached = u?.cached_input_tokens ?? 0;
  if (![input, output, cached].every(Number.isFinite) || cached > input || input + output !== tokens) return undefined;
  return { input: input - cached, output, cacheRead: cached, cacheWrite: 0 };
}

/** The person's own text of a user message, or '' when it is only injected context. */
function userText(content) {
  if (!Array.isArray(content)) return '';
  return content
    .filter(part => part?.type === 'input_text' && typeof part.text === 'string' && !INJECTED.test(part.text))
    .map(part => part.text)
    .join('\n')
    .trim();
}

/** What the person typed: Codex wraps attachments and references around it, and its auto-reviewer and automations send synthetic prompts, with the request after a marker. */
function typedText(text) {
  if (/^\s*(The following is the Codex agent history|<heartbeat>)/.test(text)) return '';
  const marker = text.indexOf('## My request:');
  const typed = marker >= 0 ? text.slice(marker + '## My request:'.length) : text;
  if (marker < 0 && /^\s*#{1,2} (Files mentioned|Referenced)/.test(text)) return '';
  return typed.replace(/<\/?image\b[^>]{0,300}>/g, ' ');
}

function promptEvent(time, text, session, project) {
  return { source: SOURCE, kind: 'prompt', time, command: slashCommand(text), polite: isPolite(text), session, ...promptWords(typedText(text)), project };
}

/** Reads one rollout file into events. Prefers explicit user_message events over response_item messages. */
async function readRollout(file, home, warn, seen) {
  let session = basename(file);
  let project;
  let model;
  let lastTotal = null;
  const explicit = [];
  const fallback = [];
  const replies = [];
  let pending = { tools: [], linesAdded: 0, linesRemoved: 0 };
  let pendingTime = 0;
  const markFresh = (kind, time, key) => {
    const k = `${kind}|${time}|${key}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };

  for await (const row of readJsonl(file, warn)) {
    const p = row?.payload;
    const time = toMs(row?.timestamp);
    if (!p || !Number.isFinite(time)) continue;
    if (row.type === 'session_meta' || row.type === 'turn_context') project = projectId(p.cwd, home) ?? project;
    if (row.type === 'session_meta' && p.id) session = String(p.id);
    else if (row.type === 'turn_context' && p.model) model = p.model;
    else if (row.type === 'event_msg' && p.type === 'user_message' && typeof p.message === 'string') {
      const text = p.message.trim();
      if (text && markFresh('p', time, sha(text))) explicit.push(promptEvent(time, text, session, project));
    } else if (row.type === 'response_item' && p.type === 'message' && p.role === 'user') {
      const text = userText(p.content);
      if (text && markFresh('p', time, sha(text))) fallback.push(promptEvent(time, text, session, project));
    } else if (row.type === 'event_msg' && p.type === 'token_count') {
      const total = p.info?.total_token_usage?.total_tokens;
      const tokens = p.info?.last_token_usage?.total_tokens;
      // An identical cumulative total means the same usage was logged twice.
      if (!(tokens > 0) || (Number.isFinite(total) && total === lastTotal)) continue;
      lastTotal = total;
      if (!markFresh('t', time, total)) continue;
      // Tool calls made since the last token_count belong to this reply.
      const split = tokenSplit(p.info.last_token_usage, tokens);
      replies.push({ source: SOURCE, kind: 'reply', time, model, tokens, ...(split && { tokenSplit: split }), session, ...pending });
      pending = { tools: [], linesAdded: 0, linesRemoved: 0 };
    } else if (row.type === 'response_item' && (p.type === 'function_call' || p.type === 'custom_tool_call') && p.name) {
      const { added, removed } = patchLines(p.input ?? p.arguments);
      pending.tools.push(p.name);
      pending.linesAdded += added;
      pending.linesRemoved += removed;
      pendingTime = time;
    }
  }
  if (pending.tools.length) replies.push({ source: SOURCE, kind: 'reply', time: pendingTime, model, session, ...pending });
  return [...(explicit.length ? explicit : fallback), ...replies];
}

/** @param {import('../events.mjs').SourceContext} ctx */
export async function* read({ home, env, warn }) {
  const dir = env.CODEX_HOME || join(home, '.codex');
  if (!existsSync(dir)) return;
  const files = [
    ...walk(join(dir, 'sessions'), n => /^rollout-.*\.jsonl(\.gz|\.zst)?$/.test(n)),
    ...walk(join(dir, 'archived_sessions'), n => /^rollout-.*\.jsonl(\.gz|\.zst)?$/.test(n)),
  ];
  const seen = new Set();
  for (const file of files) {
    try {
      yield* await readRollout(file, home, warn, seen);
    } catch {
      warn('A Codex session file could not be decompressed and was skipped');
    }
  }
}
