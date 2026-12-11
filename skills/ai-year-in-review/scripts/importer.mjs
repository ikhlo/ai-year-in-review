// Turns --import paths (folders or .zip files) into [{ source, dir }].
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importSources } from './sources/index.mjs';

const tempDirs = [];
let hooked = false;

/** Makes sure extracted exports are deleted however the process ends. Registered once. */
function removeOnExit() {
  if (hooked) return;
  hooked = true;
  process.on('exit', cleanup);
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    process.on(signal, () => process.exit(code));
  }
}

/** Extracts a zip into a fresh temp dir. Returns null (after warning) on failure. */
function extract(zip, warn) {
  const tmp = mkdtempSync(join(tmpdir(), 'ai-year-'));
  tempDirs.push(tmp);
  removeOnExit();
  // Zip-slip: unzip (and Expand-Archive) refuse entries that escape the target folder by default.
  const [cmd, args] =
    process.platform === 'win32'
      ? ['powershell', ['-NoProfile', '-Command', 'Expand-Archive', '-LiteralPath', zip, '-DestinationPath', tmp, '-Force']]
      : ['unzip', ['-qq', '-o', zip, '-d', tmp]];
  try {
    execFileSync(cmd, args, { stdio: 'pipe' });
    return tmp;
  } catch (err) {
    warn(err.code === 'ENOENT' ? `Cannot unpack a .zip: "${cmd}" is not installed. Unzip it yourself and pass the folder.` : 'A .zip file could not be unpacked');
    return null;
  }
}

/**
 * @param {string[]} paths
 * @param {(message: string) => void} warn
 * @returns {Promise<{source: typeof importSources[number], dir: string}[]>}
 */
export async function resolveImports(paths, warn) {
  const found = [];
  for (const path of paths) {
    let stat;
    try {
      stat = statSync(path);
    } catch {
      warn('An --import path does not exist');
      continue;
    }
    const dir = stat.isDirectory() ? path : extract(path, warn);
    if (!dir) continue;
    const sources = importSources.filter(s => s.matches(dir));
    if (!sources.length) warn('An --import path did not look like a ChatGPT, Claude or Gemini export');
    found.push(...sources.map(source => ({ source, dir })));
  }
  return found;
}

/** Removes every temp dir created by resolveImports. */
export function cleanup() {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}
