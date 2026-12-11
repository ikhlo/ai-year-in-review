# Recap v2: fun and impressive slides

## Intent
The carousel is an ad for the repo. Someone scrolling LinkedIn should see it and think "I want mine", then grab the code. So we favor **fun and impressive** over serious. Every slide should be screenshot-worthy, and the last slide should hand over the exact action.

## Goals
- Tell the year as a story: growth over time, who replaced whom.
- Give each person a shareable identity: a persona that rarely repeats between two friends.
- Make the big numbers mean something: a fun equivalent for tokens and an estimated API cost.
- Fix the numbers that mislead today. The full list:
  - the token total, which is mostly cache;
  - lines added and removed, which cover only ~30 days for Claude Code but read as the year;
  - the tool list, which has the same 30-day problem and is dropped.
  If another number turns out false while building, fix it too and mention it.
- End on a copy-paste prompt.

## Non-goals and anti-goals
- **Non-goals:** a serious productivity report. Charts for experts. Any network call. Any AI call in the default run.
- **Anti-goals (failures even if the code works):**
  - showing prompt text or project names;
  - a number that is false or presented as covering more than it does;
  - a persona that most people share;
  - a carousel so long that people stop before the CTA.

## Constraints (unchanged from v1)
- Zero-dependency Node ESM, Node 22.5+.
- Local-only, prompt text is never stored or shown.
- Headless Chrome renders 1080×1350 slides.
- Audienceful editorial design (Inter, Pixelify Sans, one blue accent).
- `--export`/`--merge` must carry any new fields across computers.

## Approaches considered for the persona
1. **Fixed list with rules.** Simple, but about 10 outcomes, so many people get the same.
2. **Adjective + noun from the two strongest traits** (chosen). Deterministic, about 100 combinations, each backed by 2-3 numeric proofs.
3. **The running agent writes it.** More creative, but it breaks "one command, no AI" and gives nothing when the script runs alone.

The user picked 2, with a fallback: if the output looks bland on real data, move to 3.
- **Who decides:** the user, after seeing option 2 rendered on their real data.
- **Do not build `--persona` now.** Option 3 (the agent passes `--persona "<text>"`, option 2 stays the default) is a follow-up only if the user asks for it.

## What changes (user decisions marked ✔, my calls marked ◇)

### New slide: the year in one chart ✔
- Prompts per month, Jan→Dec, stacked by assistant, with the assistant logos in the legend.
- One sentence on top, picked from the data, e.g. "September was my peak: 353 prompts", or "Codex took over in October".
- ◇ Months after the run date are drawn empty.

### New slide: persona ✔ (option 2, shown by default)
- ◇ `--no-persona` hides it.
- Traits are scored 0–1 from stats. Each has a fixed adjective and noun. The strongest trait gives the adjective, the second gives the noun.
- Candidate traits:
  - night share (prompts 21h–4h) → "Nocturnal" / "Night Shipper";
  - early share (5h–9h);
  - one-word prompt share → "Terse" / "Commander";
  - average words per prompt (long) → "Novelist";
  - subagent share → "Delegator";
  - single-assistant loyalty vs many assistants → "Loyal" / "Polyglot";
  - streak and active days → "Relentless";
  - weekend share;
  - polite share → "Courteous";
  - burstiness (busiest day / mean).
- Shows the title in big type, plus 2–3 proofs ("41% of prompts after 9 pm", "30% one-word prompts").
- ◇ Placed second to last, as the climax just before the CTA.

### Tokens: fun equivalent ✔
- Keep the token total, labelled "incl. cache".
- Add one equivalent, chosen by order of magnitude from a small ladder of well-known texts (a novel → a long book series → all of English Wikipedia).
- ◇ Each ladder entry has a cited word count, converted at ~1.33 tokens/word.

### Estimated API cost ✔ shown by default
The user said "show cost". ◇ My reading: on by default, with `--no-cost` to hide it.
- **Model:** a small price table per model family (input, output, cache read, cache write) in one file, with the date it was checked. Cost = Σ tokens by type × price.
- **Split by type:** the token split per type must be carried: input, output, cacheRead, cacheWrite.
  - Claude Code transcripts: `message.usage`.
  - Codex `token_count`: input, cached_input, output.
  - The Claude Code backfill uses `stats-cache.json` `modelUsage`, which is split by type but all-time, so prorate it with `dailyModelTokens`.
- **Unknown model or source without a split:** excluded. The slide says "for the models I could price".
- **Label:** "≈ $X at API prices". Never presented as money actually spent.

### Code slide ◇
- Drop the tool list.
- Keep lines added and removed, with the period they cover ("since Nov 11" when the transcripts only go back 30 days).
- Add **projects**: count of distinct project folders per year, across all assistants and computers.
- **Which sources:** every source that logs a working folder: Claude Code `history.jsonl` `project`, Codex session `cwd`, and Gemini CLI, OpenCode, Copilot CLI and Cursor where available.
- ◇ **Hash rule:** hash the path relative to the home folder (e.g. `Projects/foo`), without source or computer. One repo used from two assistants, or on two computers with the same layout, then counts once.
- **Accepted risk:** a common path could be guessed from its hash. The export file only travels between the person's own computers and is never published.
- Count only. Paths never leave the source module.

### Fun slide additions ✔
- Share of one-word prompts.
- Average words per prompt.
- ✔ **Favorite word.** The word the person types most across all prompts.
  - **Shown by default.** `--no-top-word` hides it.
  - **Excluded:** stop words (at least English and French; ◇ add Spanish and German if cheap), words under 3 letters, numbers, URLs, paths, slash commands and code-like tokens.
  - ◇ **Privacy:** sources count words in memory. Only aggregated counts leave the source, never per-prompt word lists. The export carries the top 50 words with counts, so merges stay correct without shipping prompt content. `--save-stats` keeps only the winning word.

### Last slide ✔
Shows the full prompt to paste:
> "Use github.com/ikhlo/ai-year-in-review to make my AI year in review"

The repo link stays.

### Event contract changes
- New optional AiEvent fields:
  - `words` (prompt word count);
  - `oneWord` (`true` when the prompt is a single word);
  - `project` (opaque hash, per source);
  - `tokenSplit {input, output, cacheRead, cacheWrite}`.
- Export format becomes **version 2**. ◇ Version 1 files still load, without the new fields.

## Carousel order ◇
1. cover
2. crew
3. year chart
4. volume + cost
5. hours
6. models
7. code
8. fun
9. persona
10. coverage + CTA

That is 10 slides. Slides with no data are skipped as today.

## Left to the builder
- Exact trait formulas and thresholds, and the adjective and noun lists. Tune them on the real data and on `test/fixtures/sample-stats.json` so the outcomes vary.
- Price table values (current public prices).
- The equivalent ladder sources.
- Chart styling within the Audienceful system.
- Tests for each new stat, the persona choice, cost math and export v2 round-trip.
- Regenerate `docs/preview`, and update SKILL.md and CHANGELOG.
- ✔ The README options table lists **every** flag, including the new ones: `--no-cost`, `--no-persona`, `--no-top-word`.
