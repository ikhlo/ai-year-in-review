import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PLUMBING_COMMANDS, isPolite, projectId, readJsonl, slashCommand, toMs } from '../events.mjs';

import { promptWords } from '../words.mjs';

export const id = 'antigravity';
export const label = 'Antigravity';
export const surface = 'ide';

// IDE conversations are opaque protobuf, so only the file time is usable.
// The CLI (agy) keeps history.jsonl (prompt times, as in Claude Code) and one SQLite .db per conversation;
// the .db name is the conversationId, so prompts and their .db count as one session.
export async function* read(ctx) {
  let warned = false;
  const cli = join(ctx.home, '.gemini', 'antigravity-cli');
  const history = join(cli, 'history.jsonl');
  if (existsSync(history)) {
    for await (const row of readJsonl(history, ctx.warn)) {
      const time = toMs(row?.timestamp);
      if (!Number.isFinite(time) || typeof row?.display !== 'string') continue;
      if (row.type === 'slash_command') {
        const command = slashCommand(row.display);
        if (command && !PLUMBING_COMMANDS.has(command)) yield { source: id, kind: 'command', time, command };
        continue;
      }
      yield { source: id, kind: 'prompt', time, polite: isPolite(row.display), session: row.conversationId, ...promptWords(row.display), project: projectId(row.workspace, ctx.home) };
    }
  }
  const cliDir = join(cli, 'conversations');
  if (existsSync(cliDir)) {
    for (const name of readdirSync(cliDir)) {
      if (!name.endsWith('.db')) continue;
      try {
        const st = statSync(join(cliDir, name));
        if (!st.isFile()) continue;
        const time = st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs;
        if (Number.isFinite(time)) yield { source: id, kind: 'session', time, session: name.slice(0, -3) };
      } catch {
        if (!warned) ctx.warn('some Antigravity conversation files could not be read');
        warned = true;
      }
    }
  }
  for (const folder of ['antigravity', 'antigravity-ide']) {
    const dir = join(ctx.home, '.gemini', folder, 'conversations');
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.pb')) continue;
      try {
        const st = statSync(join(dir, name));
        if (!st.isFile()) continue;
        const time = st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs;
        if (Number.isFinite(time)) yield { source: id, kind: 'session', time, session: name };
      } catch {
        if (!warned) ctx.warn('some Antigravity conversation files could not be read');
        warned = true;
      }
    }
  }
}
