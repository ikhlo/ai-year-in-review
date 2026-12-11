// Claude Code: prompts from history.jsonl, replies from project transcripts, stats-cache.json fills the gaps.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLUMBING_COMMANDS, countLines, isPolite, projectId, readJsonl, slashCommand, toMs, walk } from '../events.mjs';
import { promptWords } from '../words.mjs';

export const id = 'claude-code';
export const label = 'Claude Code';
export const surface = 'cli';

// Built-in Claude Code commands are not prompts (they only feed the go-to command); user, skill and plugin commands (/review, /ship) are kept.
const SKIPPED_COMMANDS = new Set(`/exit /quit /clear /login /logout /resume /usage /cost /model /config /status /help /doctor
  /compact /context /permissions /memory /mcp /hooks /agents /plugin /plugins /ide /theme /vim /terminal-setup /upgrade
  /release-notes /bug /feedback /export /add-dir /init /rewind /stats /fast /effort /privacy-settings /output-style
  /statusline /todos /tasks`.split(/\s+/));
const SOURCE = id;

/** Local calendar key YYYY-MM-DD of an epoch ms. */
const dayKey = ms => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Lines added/removed by one tool_use block. */
function toolLines({ name, input }) {
  if (!input) return { added: 0, removed: 0 };
  if (name === 'Edit') return { added: countLines(input.new_string), removed: countLines(input.old_string) };
  if (name === 'Write') return { added: countLines(input.content), removed: 0 };
  if (name === 'MultiEdit' && Array.isArray(input.edits)) {
    return input.edits.reduce(
      (t, e) => ({ added: t.added + countLines(e?.new_string), removed: t.removed + countLines(e?.old_string) }),
      { added: 0, removed: 0 },
    );
  }
  return { added: 0, removed: 0 };
}

async function* prompts(dir, home, warn) {
  const file = join(dir, 'history.jsonl');
  if (!existsSync(file)) return;
  for await (const row of readJsonl(file, warn)) {
    const time = toMs(row?.timestamp);
    if (!Number.isFinite(time) || typeof row.display !== 'string') continue;
    const command = slashCommand(row.display);
    if (command && SKIPPED_COMMANDS.has(command)) {
      if (!PLUMBING_COMMANDS.has(command)) yield { source: SOURCE, kind: 'command', time, command };
      continue;
    }
    const project = projectId(row.project, home);
    yield { source: SOURCE, kind: 'prompt', time, command, polite: isPolite(row.display), session: row.sessionId, ...promptWords(row.display), project };
  }
}

/** Yields one reply per message.id; usage is counted once, tool calls are gathered once per tool_use id. */
export async function* transcriptReplies(dir, warn, source = SOURCE) {
  const files = walk(join(dir, 'projects'), name => name.endsWith('.jsonl'));
  const replies = new Map();
  const seenBlocks = new Map();
  for (const file of files) {
    for await (const row of readJsonl(file, warn)) {
      const msg = row?.type === 'assistant' ? row.message : null;
      if (!msg?.id || msg.model === '<synthetic>') continue;
      let reply = replies.get(msg.id);
      if (!reply) {
        const time = toMs(row.timestamp);
        if (!Number.isFinite(time)) continue;
        const u = msg.usage ?? {};
        const tokens =
          (u.input_tokens ?? 0) + (u.output_tokens ?? 0) +
          (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
        const tokenSplit = {
          input: u.input_tokens ?? 0, output: u.output_tokens ?? 0,
          cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0,
        };
        reply = { source, kind: 'reply', time, model: msg.model, tokens, tokenSplit, tools: [], linesAdded: 0, linesRemoved: 0 };
        replies.set(msg.id, reply);
        seenBlocks.set(reply, new Set());
      }
      const seen = seenBlocks.get(reply);
      const blocks = Array.isArray(msg.content) ? msg.content : [];
      for (const [index, block] of blocks.entries()) {
        if (block?.type !== 'tool_use' || !block.name) continue;
        // The same message is logged in several files (resumed sessions); count each tool call once.
        const key = block.id ?? `${msg.id}:${index}`;
        if (seen.has(key)) continue;
        seen.add(key);
        reply.tools.push(block.name);
        const { added, removed } = toolLines(block);
        reply.linesAdded += added;
        reply.linesRemoved += removed;
      }
    }
  }
  yield* replies.values();
}

/** Splits `tokens` by the lifetime ratios of one stats-cache modelUsage entry; floors, remainder goes to the largest part. */
function prorate(tokens, usage) {
  if (!usage) return undefined;
  const w = {
    input: usage.inputTokens ?? 0, output: usage.outputTokens ?? 0,
    cacheRead: usage.cacheReadInputTokens ?? 0, cacheWrite: usage.cacheCreationInputTokens ?? 0,
  };
  const total = w.input + w.output + w.cacheRead + w.cacheWrite;
  if (!(total > 0)) return undefined;
  const split = Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Math.floor((tokens * v) / total)]));
  const largest = Object.keys(w).reduce((a, b) => (w[b] > w[a] ? b : a));
  split[largest] += tokens - Object.values(split).reduce((a, b) => a + b, 0);
  return split;
}

/**
 * Back-fills tokens the transcripts no longer hold: per (day, model), cache minus transcript tokens, as 'usage' events.
 * stats-cache.json days are local calendar days (same as dayKey). That could not be checked against data on the
 * author's machine (transcripts and cache did not overlap), so it follows Claude Code's local-date formatting.
 */
function* cacheUsage(dir, transcriptTokens, warn) {
  const file = join(dir, 'stats-cache.json');
  if (!existsSync(file)) return;
  let cache;
  try {
    cache = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    warn('stats-cache.json is unreadable and was skipped');
    return;
  }
  for (const day of Array.isArray(cache?.dailyModelTokens) ? cache.dailyModelTokens : []) {
    if (!day?.date) continue;
    const [y, m, d] = String(day.date).split('-').map(Number);
    const time = new Date(y, m - 1, d, 12).getTime();
    if (!Number.isFinite(time)) continue;
    for (const [model, tokens] of Object.entries(day.tokensByModel ?? {})) {
      if (model === '<synthetic>') continue;
      const missing = tokens - (transcriptTokens.get(`${day.date}|${model}`) ?? 0);
      if (missing <= 0) continue;
      const ev = { source: SOURCE, kind: 'usage', time, model, tokens: missing };
      const tokenSplit = prorate(missing, cache.modelUsage?.[model]);
      if (tokenSplit) ev.tokenSplit = tokenSplit;
      yield ev;
    }
  }
}

/** @param {import('../events.mjs').SourceContext} ctx */
export async function* read({ home, env, warn }) {
  const dir = env.CLAUDE_CONFIG_DIR || join(home, '.claude');
  if (!existsSync(dir)) return;
  yield* prompts(dir, home, warn);
  const transcriptTokens = new Map();
  for await (const reply of transcriptReplies(dir, warn)) {
    const key = `${dayKey(reply.time)}|${reply.model}`;
    transcriptTokens.set(key, (transcriptTokens.get(key) ?? 0) + reply.tokens);
    yield reply;
  }
  yield* cacheUsage(dir, transcriptTokens, warn);
}
