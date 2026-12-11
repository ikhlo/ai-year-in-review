// Fills the slide template with stats and asks a local headless Chromium for PNGs and a PDF.
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
export const WIDTH = 1080;
export const HEIGHT = 1350;

/** Finds Chrome, Chromium, Edge or Brave. Throws with a fix when none is installed. */
export function findBrowser(explicit) {
  if (explicit) {
    if (existsSync(explicit)) return resolve(explicit);
    throw new Error('The path given to --browser does not exist.');
  }
  const candidates = [];
  if (process.platform === 'darwin') {
    for (const app of ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser']) {
      candidates.push(`/Applications/${app}.app/Contents/MacOS/${app}`);
    }
  }
  if (process.platform === 'win32') {
    for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]) {
      if (root) candidates.push(join(root, 'Google/Chrome/Application/chrome.exe'), join(root, 'Microsoft/Edge/Application/msedge.exe'));
    }
  }
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter(isAbsolute)) {
    for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) {
      candidates.push(join(dir, name));
    }
  }
  const found = candidates.find(path => existsSync(path));
  if (!found) throw new Error('A Chromium browser is needed to draw the slides. Install Chrome or pass --browser /path/to/chrome.');
  return found;
}

const dataUrl = (type, bytes) => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;

/** Reads the bundled logos as data URLs keyed by file name. Monochrome ones are painted in the slide ink. */
async function logos() {
  const dir = join(ASSETS, 'logos');
  const names = readdirSync(dir).filter(f => f.endsWith('.svg'));
  const entries = await Promise.all(names.map(async f => {
    const svg = (await readFile(join(dir, f), 'utf8')).replaceAll('currentColor', '#1c1917');
    return [f.slice(0, -4), dataUrl('image/svg+xml', svg)];
  }));
  return Object.fromEntries(entries);
}

/** Builds the self-contained slide page for these stats. */
export async function slidesHtml(stats) {
  const [template, inter, pixel, logoUrls] = await Promise.all([
    readFile(join(ASSETS, 'slides.html'), 'utf8'),
    readFile(join(ASSETS, 'fonts', 'Inter.ttf')),
    readFile(join(ASSETS, 'fonts', 'DepartureMono.otf')),
    logos(),
  ]);
  // JSON inside a <script>: escape '<' so no value can close the tag.
  const json = JSON.stringify(stats).replace(/</g, '\\u003c');
  return template
    .replace('{{INTER}}', dataUrl('font/ttf', inter))
    .replace('{{PIXEL}}', dataUrl('font/otf', pixel))
    .replace('/*LOGOS*/{}', () => JSON.stringify(logoUrls))
    .replace('/*STATS*/null', () => json);
}

/** Checks the PNG signature, size and final IEND chunk, so a cut-off capture is never saved. */
export function validatePng(png) {
  const ok = png.length > 20000 &&
    png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
    png.readUInt32BE(16) === WIDTH && png.readUInt32BE(20) === HEIGHT &&
    png.subarray(-12).equals(Buffer.from('0000000049454e44ae426082', 'hex'));
  if (!ok) throw new Error('The browser produced an incomplete slide. Try another browser with --browser.');
}

function chrome(browser, profile, extra, url) {
  return run(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--disable-sync', '--disable-component-update', '--hide-scrollbars',
    '--force-device-scale-factor=1', `--window-size=${WIDTH},${HEIGHT}`, '--virtual-time-budget=3000',
    `--user-data-dir=${profile}`, ...extra, url,
  ], { timeout: 90_000, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
}

/**
 * Renders one PNG per slide plus carousel.pdf into outDir.
 * @returns {Promise<string[]>} Paths of the files written.
 */
export async function render(stats, outDir, browser) {
  if (existsSync(outDir) && readdirSync(outDir).length) {
    throw new Error('The output folder is not empty. Choose a new one with --out.');
  }
  const work = await mkdtemp(join(tmpdir(), 'ai-year-'));
  try {
    const page = join(work, 'slides.html');
    await writeFile(page, await slidesHtml(stats), { mode: 0o600 });
    const url = pathToFileURL(page).href;

    const { stdout } = await chrome(browser, join(work, 'p0'), ['--dump-dom'], url);
    const count = Number(/data-count="(\d+)"/.exec(stdout)?.[1]);
    if (!count) throw new Error('The slide page did not build. Run with --stats on a sample to debug.');

    await mkdir(outDir, { recursive: true });
    const written = [];
    // ponytail: one browser launch per slide (~1 s each); switch to DevTools protocol if this ever gets slow.
    await Promise.all(Array.from({ length: count }, async (_, i) => {
      const shot = join(work, `shot-${i + 1}.png`);
      await chrome(browser, join(work, `p${i + 1}`), [`--screenshot=${shot}`], `${url}?slide=${i + 1}`);
      const png = await readFile(shot);
      validatePng(png);
      const target = join(outDir, `slide-${String(i + 1).padStart(2, '0')}.png`);
      await writeFile(target, png, { flag: 'wx' });
      written.push(target);
    }));

    const pdf = join(outDir, 'carousel.pdf');
    await chrome(browser, join(work, 'pdf'), [`--print-to-pdf=${pdf}`, '--no-pdf-header-footer', '--print-to-pdf-no-header'], url);
    if (!existsSync(pdf)) throw new Error('The browser did not write the PDF.');
    written.sort().push(pdf);
    return written;
  } catch (error) {
    if (error.code === 'ETIMEDOUT' || error.killed) throw new Error('The browser took too long. Try again or pass another --browser.');
    throw error;
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 3 });
  }
}
