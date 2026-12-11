# AI Year in Review

How many prompts did you send to AI this year? Which assistant got most of them? What hour do you code with an agent? How many times did you say please?

This tool reads the history that your AI assistants keep on your computer and turns it into a **carousel of up to 10 slides** (1080 × 1350 PNG files plus one PDF), ready for LinkedIn or Instagram.

<p align="center">
  <img src="docs/preview/slide-01.png" width="170" alt="Cover slide: My 2026 with AI, with the logo of each assistant">
  <img src="docs/preview/slide-02.png" width="170" alt="Share of prompts per assistant, with logos">
  <img src="docs/preview/slide-03.png" width="170" alt="Prompts per month stacked by assistant: Codex took over in October">
  <img src="docs/preview/slide-04.png" width="170" alt="2.4 billion tokens, a long book series 1,629 times over, and about $1,187 at API prices">
  <img src="docs/preview/slide-05.png" width="170" alt="Prompts by hour of the day and by weekday, with a 9-to-5er badge">
  <br>
  <img src="docs/preview/slide-06.png" width="170" alt="Models used, grouped by maker">
  <img src="docs/preview/slide-07.png" width="170" alt="Lines added and removed by the coding agents, and 23 projects">
  <img src="docs/preview/slide-08.png" width="170" alt="Little things: favorite word deploy, words per prompt, one-word prompts, please count">
  <img src="docs/preview/slide-09.png" width="170" alt="Persona slide in blue: The Polyglot Diplomat, with three proofs">
  <img src="docs/preview/slide-10.png" width="170" alt="Closing slide: the prompt to paste into your coding agent, the repo link and the data sources">
  <br>
  <em>Example made with fictional data.</em>
</p>

## Make yours

Paste this into your favorite coding agent (Claude Code, Codex, Gemini CLI, Cursor, Copilot, OpenCode, Antigravity...):

```text
Use https://github.com/ikhlo/ai-year-in-review to make my AI year in review from my local history and show me the slides.
```

The agent clones the repo, reads `skills/ai-year-in-review/SKILL.md` and runs one command. It reads the history of every assistant on your computer, not only its own.

In Claude Code you can also install it as a plugin, then ask "make my AI year in review":

```text
/plugin marketplace add ikhlo/ai-year-in-review
/plugin install ai-year-in-review@ai-year-in-review
```

No agent? Run the command yourself, see below.

## Run it yourself

You need Node.js 22.15 or newer (22.5 works too, without Codex's compressed sessions) and Chrome, Chromium, Edge or Brave. There is nothing to install, and no AI runs: the Claude Code skill only runs this same command for you.

```sh
git clone --depth 1 https://github.com/ikhlo/ai-year-in-review.git
cd ai-year-in-review
node skills/ai-year-in-review/scripts/review.mjs
```

The slides go into `./ai-year-in-review-YYYY/`.

| Option | What it does |
| --- | --- |
| `--year YYYY` | Pick a calendar year. The default is this year. |
| `--out DIR` | Pick the output folder. It must be new or empty. |
| `--import PATH` | Add a web chat export (`.zip` or folder). You can repeat it. |
| `--only a,b` | Read only some sources, e.g. `--only claude-code,codex`. |
| `--export FILE` | Save this computer's events to a file and stop. No browser needed. |
| `--label NAME` | Name this computer inside an export (default `laptop`). |
| `--merge FILE` | Add an export from another computer. You can repeat it. |
| `--browser PATH` | Use a specific Chromium browser. |
| `--save-stats FILE` | Also save the numbers as JSON. It holds counts and times, plus your favorite word and go-to command (`--no-top-word` removes them). No prompts, paths or project names. |
| `--stats FILE` | Draw slides from a saved JSON instead of scanning. |
| `--no-cost` | Leave out the API cost estimate. |
| `--no-persona` | Leave out the persona slide. |
| `--no-top-word` | Hide your favorite word and go-to command, the only typed text the slides show. |
| `--help`, `-h` | Show the options. |

## What's in the carousel

1. Cover with the logo of each assistant
2. Your crew: share of prompts per assistant
3. Your year, month by month
4. Volume and cost: prompts, tokens (with the book equivalent), active days and the API-price estimate (cost hidden with `--no-cost`)
5. Hours: when you prompt
6. Models you used
7. Code: lines changed and subagent jobs for the period covered, and project count
8. Fun facts: please count, favorite command, favorite word, busiest day
9. Your persona
10. Coverage of what was read, and a prompt to make your own

Cost is shown as "≈ $X at API prices". It is an estimate from list prices for the tokens counted, never money you spent: subscriptions and cached context make the real bill very different. The persona is a playful label picked from your two strongest habits (`--no-persona` hides it). The favorite word is the word you type most in prompts, and the go-to command is your most-used slash command, built-in ones like `/rewind` included (`--no-top-word` hides both).

## What it reads

Every source is optional. Missing tools are skipped without fuss.

| Assistant | Where | What you get |
| --- | --- | --- |
| Claude Code (terminal and desktop app) | `~/.claude` | Prompts for the whole year, plus tokens, models, tools, subagents and lines changed |
| Claude Cowork (Claude Desktop agent mode) | `Claude/local-agent-mode-sessions` in the Claude Desktop folder (macOS `~/Library/Application Support`, Windows `%APPDATA%`, Linux `~/.config`) | Prompts, tokens, models, tools and lines changed |
| Codex (terminal and desktop app) | `~/.codex` | Prompts, tokens, models, tools and lines changed |
| Gemini CLI | `~/.gemini/tmp` | Prompts, tokens and models |
| Cursor | `state.vscdb` | Prompts and models (experimental) |
| OpenCode | `~/.local/share/opencode` (`opencode.db` or `storage/`) | Prompts, tokens, models and tools (experimental) |
| GitHub Copilot CLI | `~/.copilot/session-state` | Prompts, models, output tokens and tools (experimental) |
| Copilot Chat (VS Code) | `workspaceStorage/*/chatSessions` | Prompts and models (experimental) |
| Antigravity | `~/.gemini/antigravity`, `~/.gemini/antigravity-cli` | CLI: prompts and conversations. IDE: number of conversations only, because the files are binary |
| ChatGPT | export `.zip` via `--import` | Prompts and models |
| claude.ai / Claude app | export `.zip` via `--import` | Prompts |
| Gemini web | Google Takeout `.zip` via `--import` | Prompts |

Web chats live on the vendor's servers, not on your computer. To include them, request an export:

- ChatGPT: Settings → Data controls → Export.
- Claude: Settings → Privacy → Export data.
- Gemini: [Google Takeout](https://takeout.google.com) → My Activity → Gemini Apps, in JSON.

Then pass the `.zip` with `--import`.

### Several computers

Use assistants on two laptops? Make one total:

```sh
# on laptop B
node skills/ai-year-in-review/scripts/review.mjs --export ~/laptop-b.json --label laptop-b
# copy laptop-b.json to laptop A (AirDrop, USB...), then on laptop A
node skills/ai-year-in-review/scripts/review.mjs --merge ~/laptop-b.json
```

The same assistant on both computers counts as one, with the numbers added. The file holds counts, times, model and tool names, hashed project ids and your 50 most-typed words. It holds no prompts, paths or project names. Use the same `--year` on both.

### Keep a full year of Claude Code data

Claude Code deletes its transcripts after 30 days by default. Your prompts survive in `history.jsonl` and older token counts survive in `/stats`'s cache, so the tool combines all three sources. Tool and line counts still only cover what is left. To keep everything for next year, add this to `~/.claude/settings.json`:

```json
{ "cleanupPeriodDays": 400 }
```

## Privacy

- **It all runs locally.** It sends nothing over the network, and the browser runs headless with networking features turned off.
- **Prompt text is never stored.** It is only read to spot "please / thanks / merci", slash command names and word counts. The only typed text shown is your favorite word and go-to command; `--no-top-word` hides both.
- **The slides show counts, dates, your time zone's city, model names, your top slash command and your favorite word.** They never show project names, file paths or conversation titles.
- **Token totals include cached context**, so they are much larger than what you are billed. Local counts are not a bill.

## How it is built

- Each source is one file in `skills/ai-year-in-review/scripts/sources/`.
- Each source yields simple events: a prompt, a reply or a session, with a time and an optional model, token count and tools.
- `stats.mjs` sums the events.
- `slides.html` draws the slides, and headless Chrome takes the screenshots.
- It uses only Node built-ins.

```sh
just test   # or: node --test "test/*.test.mjs"
```

Want to add an assistant? Write one source file and one test with a fake home folder, then open a pull request.

This is an independent community project, not affiliated with any AI vendor. It was inspired by [codex-year-in-review](https://github.com/anisayari/codex-year-in-review). The Inter and Departure Mono fonts are under the SIL Open Font License ([Inter](skills/ai-year-in-review/assets/fonts/OFL-Inter.txt), [Departure Mono](skills/ai-year-in-review/assets/fonts/OFL-DepartureMono.txt)). Assistant logos come from [Lobe Icons](https://github.com/lobehub/lobe-icons) under the [MIT License](skills/ai-year-in-review/assets/logos/LICENSE-lobe-icons.txt); they are trademarks of their owners.
