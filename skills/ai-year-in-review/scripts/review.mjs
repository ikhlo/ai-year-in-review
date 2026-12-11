#!/usr/bin/env node
// Entry point: scan local AI assistants (and optional exports), summarize the year, draw the carousel.
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildExport, loadExport } from './exchange.mjs';
import { cleanup, resolveImports } from './importer.mjs';
import { findBrowser, render } from './render.mjs';
import { importSources, localSources } from './sources/index.mjs';
import { summarize } from './stats.mjs';

const HELP = `node review.mjs [options]

  --year YYYY        Calendar year (default: this year)
  --out DIR          Folder for the slides and carousel.pdf (default: ./ai-year-in-review-YYYY)
  --import PATH      A ChatGPT, claude.ai or Google Takeout export (.zip or folder). Repeatable.
  --only a,b         Only these sources: ${[...localSources, ...importSources].map(s => s.id).join(', ')}
  --export FILE      Scan, save the events to FILE and stop (no slides). For combining computers.
  --label NAME       Name of this computer inside an export (default: laptop)
  --merge FILE       Add an export made on another computer. Repeatable.
  --browser PATH     Chrome, Chromium or Edge to draw with
  --stats FILE       Draw from a saved stats JSON instead of scanning (for previews)
  --save-stats FILE  Also save the computed stats JSON (counts, plus your favorite word and go-to command)
  --no-cost          Leave out the API cost estimate
  --no-persona       Leave out the persona slide
  --no-top-word      Leave out your favorite word and go-to command (the only typed text on the slides)

Several computers: run --export on each other computer, copy the files over, then pass them with --merge.
Everything is read locally. The slides contain counts, model names, your favorite word and your go-to command only (--no-top-word hides both).`;

/** Runs each source in turn; a source that crashes is reported and skipped, never fatal. */
async function* allEvents(jobs, warn) {
  for (const { source, ctx } of jobs) {
    try {
      yield* source.read(ctx);
    } catch (error) {
      warn(`${source.label}: stopped early (${error.code ?? error.message?.slice(0, 80)})`);
    }
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      year: { type: 'string' }, out: { type: 'string' }, import: { type: 'string', multiple: true },
      only: { type: 'string' }, export: { type: 'string' }, label: { type: 'string' }, merge: { type: 'string', multiple: true }, browser: { type: 'string' }, stats: { type: 'string' },
      'save-stats': { type: 'string' },
      'no-cost': { type: 'boolean' }, 'no-persona': { type: 'boolean' }, 'no-top-word': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return console.log(HELP);

  const now = Date.now();
  const year = Number(values.year ?? new Date(now).getFullYear());
  if (!Number.isInteger(year) || year < 2020 || year > new Date(now).getFullYear()) {
    throw new Error('Choose this year or a past year with --year YYYY.');
  }
  const out = resolve(values.out ?? `ai-year-in-review-${year}`);
  if (values.stats && (values.export || values.merge)) throw new Error('--stats cannot be combined with --export or --merge.');
  const browser = values.export ? undefined : findBrowser(values.browser);

  let stats;
  if (values.stats) {
    stats = JSON.parse(readFileSync(values.stats, 'utf8'));
  } else {
    const warnings = new Set();
    const warn = message => warnings.add(message);
    const only = values.only ? new Set(values.only.split(',').map(s => s.trim())) : null;
    const ctx = { year, home: homedir(), env: process.env, warn };
    const jobs = localSources.map(source => ({ source, ctx }));
    for (const { source, dir } of await resolveImports(values.import ?? [], warn)) {
      jobs.push({ source, ctx: { ...ctx, dir } });
    }
    const picked = only ? jobs.filter(j => only.has(j.source.id)) : jobs;
    const sources = picked.map(({ source: s }) => ({ id: s.id, label: s.label, surface: s.surface }));
    const merged = (values.merge ?? []).map(file => loadExport(file, year));
    for (const m of merged) {
      for (const s of m.sources) if ((!only || only.has(s.id)) && !sources.some(x => x.id === s.id)) sources.push(s);
      warn(`merged ${m.events.length} events from "${m.host}"`);
    }
    const mergedEvents = merged.flatMap(m => m.events).filter(e => !only || only.has(e.source));
    async function* everything() {
      yield* allEvents(picked, warn);
      yield* mergedEvents;
    }
    console.error(`Reading ${picked.length} source(s) for ${year}...`);
    if (values.export) {
      try {
        const events = [];
        for await (const e of everything()) events.push(e);
        const doc = buildExport({ year, label: values.label ?? 'laptop', sources, events, extraWords: merged.flatMap(m => m.topWords) });
        writeFileSync(resolve(values.export), JSON.stringify(doc), { flag: 'wx' });
        for (const message of warnings) console.warn('warning: ' + message);
        console.log(`Saved ${doc.events.length} events from ${doc.sources.length} source(s) to ${values.export}. It holds counts, times, model names, project hashes and your 50 most-typed words, but no prompts.`);
      } finally {
        cleanup();
      }
      return;
    }
    try {
      stats = await summarize(everything(), { year, now, warnings: [], sources, extraWords: merged.flatMap(m => m.topWords) });
    } finally {
      cleanup();
    }
    stats.warnings = [...warnings];
    for (const message of stats.warnings) console.warn('warning: ' + message);
    if (!stats.sources.length) {
      throw new Error(`No AI assistant history found for ${year}. Check the year, or add a web export with --import.`);
    }
  }
  delete stats.topWords;
  if (values['no-cost']) stats.cost = null;
  if (values['no-persona']) stats.persona = null;
  if (values['no-top-word'] && stats.fun) {
    stats.fun.topWord = null;
    stats.fun.topCommand = null;
  }
  if (values['save-stats']) {
    writeFileSync(values['save-stats'], JSON.stringify(stats, null, 2), { flag: 'wx' });
  }

  for (const s of stats.sources) {
    console.log(`${s.label.padEnd(20)} ${String(s.prompts).padStart(7)} prompts ${String(s.sessions).padStart(5)} sessions ${s.tokens ? (s.tokens / 1e6).toFixed(1) + 'M tokens' : ''}`);
  }
  const files = await render(stats, out, browser);
  console.log(`\n${files.length - 1} slides and a PDF in ${out}`);
  for (const file of files) console.log(file);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
