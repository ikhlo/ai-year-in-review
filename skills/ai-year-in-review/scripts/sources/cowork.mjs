// Claude Cowork (Claude Desktop agent mode): prompts from each session's audit.jsonl, replies from its nested Claude Code transcripts.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isPolite, readJsonl, slashCommand, toMs } from '../events.mjs';
import { promptWords } from '../words.mjs';
import { transcriptReplies } from './claude-code.mjs';

export const id = 'claude-cowork';
export const label = 'Claude Cowork';
export const surface = 'desktop';

/** Claude Desktop's data folder on this platform. */
export function desktopDir({ home, env }, platform = process.platform) {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'Claude');
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Claude');
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Claude');
}

const dirs = path => (existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name) : []);

/** Text of a row the person typed, or '' for tool results, replays, injected skill text and subagent prompts. */
function typedText(row) {
  if (row?.type !== 'user' || row.parent_tool_use_id || row.isReplay || row.isSynthetic) return '';
  const content = row.message?.content;
  const text = typeof content === 'string' ? content
    : Array.isArray(content) ? content.filter(b => b?.type === 'text').map(b => b.text).join('\n') : '';
  const typed = String(text).replace(/<uploaded_files>[\s\S]*?<\/uploaded_files>/g, '').trim();
  return /^<(command-|system-reminder)/.test(typed) ? '' : typed;
}

/** @param {import('../events.mjs').SourceContext} ctx */
export async function* read(ctx) {
  const root = join(desktopDir(ctx), 'local-agent-mode-sessions');
  for (const org of dirs(root)) {
    for (const account of dirs(join(root, org))) {
      for (const session of dirs(join(root, org, account)).filter(n => n.startsWith('local_'))) {
        const dir = join(root, org, account, session);
        const audit = join(dir, 'audit.jsonl');
        if (existsSync(audit)) {
          for await (const row of readJsonl(audit, ctx.warn)) {
            const text = typedText(row);
            const time = toMs(row?._audit_timestamp);
            if (!text || !Number.isFinite(time)) continue;
            yield { source: id, kind: 'prompt', time, command: slashCommand(text), polite: isPolite(text), session, ...promptWords(text) };
          }
        }
        yield* transcriptReplies(join(dir, '.claude'), ctx.warn, id);
      }
    }
  }
}
