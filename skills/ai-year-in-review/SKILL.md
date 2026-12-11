---
name: ai-year-in-review
description: Build a shareable "my year with AI" carousel (up to 10 PNG slides + a PDF) from the person's local AI assistant history — Claude Code, Codex, Gemini CLI, OpenCode, Cursor, GitHub Copilot (VS Code and CLI), Antigravity — plus optional ChatGPT, claude.ai or Gemini web exports. Use for an AI year in review, annual AI recap, coding-assistant wrapped, or "how much did I use AI this year".
---

# AI Year in Review

Run this on the computer that holds the person's AI assistant history. Everything stays local; the slides only carry counts, model names, the person's favorite word and go-to command.

1. Pick the year (default: the current one) and an output folder that does not exist yet, in the person's working directory, e.g. `./ai-year-in-review-2026`.
2. Check the runtime: Node.js 22.15 or newer (22.5 works without compressed Codex sessions) (`node --version`) and Chrome, Chromium, Edge or Brave. With an older Node and network access, `npx --yes node@24` runs the same script.
3. Run, resolving the script path relative to this file:

   ```sh
   node scripts/review.mjs --out "/absolute/path/ai-year-in-review-2026"
   ```

   Options:
   - `--year YYYY`
   - `--import PATH` (repeatable): a ChatGPT, claude.ai or Google Takeout export, as a `.zip` or an extracted folder. Only add it when the person gives you one. Web chats are not stored on the computer, so without an export they are not counted.
   - `--only claude-code,codex`
   - `--browser /path/to/chrome`
   - `--merge FILE` (repeatable): add an export from another computer (see below).
   - `--no-cost`: hide the API cost estimate. Offer it if the person does not want to show a dollar figure.
   - `--no-persona`: hide the persona slide.
   - `--no-top-word`: hide the favorite word and go-to command, the only typed text on the slides. Offer it before they share publicly.

4. Show the slides inline (Read each PNG) and give the folder link. Then summarise in the person's language:
   - Which assistants were found.
   - Any `warning:` lines, in plain words.
   - That token totals include cached context, and the cost is an estimate at API list prices (not money spent).
   - If Claude Code was found, that it deletes transcripts after 30 days by default, so token, line and subagent counts only cover what is left. Setting `"cleanupPeriodDays": 400` in `~/.claude/settings.json` keeps next year complete.

5. More than one computer: on the other computer run `node scripts/review.mjs --export ~/laptop-b.json --label laptop-b` (no browser needed, same `--year`). Ask the person to copy the file over (AirDrop, USB), then add `--merge /path/to/laptop-b.json` to the step 3 command. The file has counts, times, hashed project ids and the 50 most-typed words, but no prompts or paths.

6. If nothing was found, say which tools were checked and offer `--import` for web chats.

Never print or quote prompt text from the history files while doing this.
