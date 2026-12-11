// Registry of every source. Order here is only the order they are scanned in.
import * as claudeCode from './claude-code.mjs';
import * as codex from './codex.mjs';
import * as geminiCli from './gemini-cli.mjs';
import * as cursor from './cursor.mjs';
import * as copilot from './copilot.mjs';
import * as copilotCli from './copilot-cli.mjs';
import * as opencode from './opencode.mjs';
import * as cowork from './cowork.mjs';
import * as antigravity from './antigravity.mjs';
import * as chatgptExport from './chatgpt-export.mjs';
import * as claudeExport from './claude-export.mjs';
import * as geminiTakeout from './gemini-takeout.mjs';

export const localSources = [claudeCode, codex, geminiCli, cursor, copilot, copilotCli, opencode, antigravity, cowork];
export const importSources = [chatgptExport, claudeExport, geminiTakeout];
