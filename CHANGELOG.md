# Changelog

## [Unreleased]

### Added
- Claude Cowork source: prompts, tokens, models and tools from Claude Desktop's agent mode.
- Antigravity CLI (`agy`): prompts and conversations are now read from `~/.gemini/antigravity-cli`.
- OpenCode source (experimental): legacy JSON storage and the SQLite database.
- GitHub Copilot CLI source (experimental). The VS Code source is now labelled "Copilot (VS Code)".
- Several computers: `--export FILE` saves one computer's events, `--merge FILE` adds them to another's total.
- Real assistant logos on the cover, crew, models and coverage slides. Claude Code, Codex and Gemini CLI use their own product logos; the models slide uses the maker's logo.
- Year chart slide: prompts month by month.
- Persona slide: a playful label from your two strongest habits.
- Token equivalent and an "≈ $X at API prices" cost estimate, never presented as money spent.
- Project count.
- Prompt word stats and your favorite word.
- A prompt to make your own carousel on the last slide.
- `--no-cost`, `--no-persona` and `--no-top-word` flags.

### Changed
- New slide design: light editorial style with Inter and the Departure Mono pixel font, flat panels and one blue accent, replacing the pastel clay look.
- The code slide drops the tool list and shows the period covered.
- Export format is now v2; v1 files still load.

### Fixed
- The same Claude model is no longer listed twice when Copilot CLI or OpenCode write its name with dots (`claude-opus-5.5`), and it gets the right price.
- Every maker on the models slide shows at least its top model, even with a small share.
- The persona says "jobs handed to subagents", like the code slide.
- The rhythm badge on the hours slide no longer shows a dark box around it in the PDF.
- The go-to command now counts built-in commands like `/rewind` and `/resume` (not plumbing like `/exit`), and Antigravity CLI commands. They still do not count as prompts.
- Tiny shares show "<1%" instead of "0%", and the persona says "assistants used regularly" so it no longer contradicts the cover count.
- Lines changed and tools are no longer presented as the whole year.
- The cost note now shows whenever some models could not be priced, and Gemini CLI tokens are priced.
- The lines period starts where every source has data, so it no longer over-claims.
- Word stats now cover Antigravity CLI, ChatGPT, claude.ai, Gemini web and Copilot (VS Code).
- `--no-top-word` also hides your go-to command, and the privacy notes say exactly what each file holds.

## [0.1.0] - 2026-12-11

### Added
- 8-slide carousel (PNG + PDF) of your year with AI assistants, drawn locally with headless Chrome.
- Local sources: Claude Code, Codex, Gemini CLI, Cursor, GitHub Copilot Chat, Antigravity.
- `--import` for ChatGPT, claude.ai and Google Takeout (Gemini) exports.
- Claude Code: full-year prompts from history, back-filled token counts for cleaned-up days.
- Claude Code plugin and skill, so one sentence builds the carousel.
