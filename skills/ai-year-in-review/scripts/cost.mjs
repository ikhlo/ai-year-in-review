// API-list-price cost estimate from token splits. Prices are USD per million tokens, checked against the vendors' pages.
export const PRICES_CHECKED = '2026-12-11';

// Not followed by a 1-2 digit minor version; an 8-digit date suffix is fine.
const NOT_MINOR = '(?!-\\d{1,2}(?!\\d))';
const re = (src, flags) => new RegExp(src.replaceAll('<NM>', NOT_MINOR), flags);
// Exact model id with an optional date suffix (-20251101 or -2026-03-01).
const exact = id => new RegExp(`^${id.replaceAll('.', '\\.')}(-\\d{8}|-\\d{4}-\\d{2}-\\d{2})?$`);

const p = (input, output, cacheRead, cacheWrite = input) => ({ input, output, cacheRead, cacheWrite });

// Most specific pattern first. Cache write is the 5-minute rate for Claude; OpenAI bills no cache write, so it equals input.
const PRICES = [
  // https://platform.claude.com/docs/en/about-claude/pricing
  [/claude-(fable|mythos)-5-2(?!\d)/, p(8, 40, 0.2, 10)],
  [/claude-(fable|mythos)-5-1(?!\d)/, p(10, 50, 0.25, 12.5)],
  [re('claude-(fable|mythos)-5<NM>'), p(10, 50, 1, 12.5)],
  [/claude-opus-5-5/, p(4, 20, 0.2, 5)],
  [re('claude-opus-(5|4-[5-8])<NM>'), p(5, 25, 0.5, 6.25)],
  [re('claude-opus-4(-1)?<NM>'), p(15, 75, 1.5, 18.75)],
  [/claude-sonnet-5-5/, p(2, 10, 0.1, 2.5)],
  [re('claude-sonnet-5<NM>'), p(2, 10, 0.2, 2.5)],
  [/claude-sonnet-4/, p(3, 15, 0.3, 3.75)],
  // Haiku 5.5 is cheaper up to 100K-token prompts; the long-prompt tier ($0.50 / $2.50) is not modelled.
  [/claude-haiku-5-5/, p(0.1, 0.5, 0.01, 0.125)],
  [/claude-haiku-4-5/, p(1, 5, 0.1, 1.25)],
  // https://developers.openai.com/api/docs/pricing (standard tier, up to 272K input tokens)
  [/gpt-6\.2-astra/, p(8, 40, 0.4)],
  [/gpt-6\.2-sol/, p(2, 10, 0.1)],
  [/gpt-6\.1-sol/, p(2, 10, 0.1)],
  [/gpt-6\.1-terra/, p(1, 5, 0.05)],
  [/gpt-6-astra/, p(10, 50, 1)],
  [/gpt-6-sol/, p(2, 10, 0.2)],
  [/gpt-6-luna/, p(0.1, 0.5, 0.01)],
  [exact('gpt-5.6-sol'), p(5, 30, 0.5)],
  [exact('gpt-5.6-terra'), p(2, 12, 0.2)],
  [exact('gpt-5.6-luna'), p(0.2, 1.2, 0.02)],
  [exact('gpt-5.5'), p(5, 30, 0.5)],
  [exact('gpt-5.5-pro'), p(30, 180, 30)], // no cached price listed: billed as input
  [exact('gpt-5.4'), p(2.5, 15, 0.25)],
  [exact('gpt-5.4-pro'), p(30, 180, 30)],
  [exact('gpt-5.4-mini'), p(0.75, 4.5, 0.075)],
  [exact('gpt-5.4-nano'), p(0.2, 1.25, 0.02)],
  [exact('gpt-5.3-codex'), p(1.75, 14, 0.175)],
  [exact('gpt-5.2'), p(1.75, 14, 0.175)],
  [exact('gpt-5.2-pro'), p(21, 168, 21)],
  [exact('gpt-5.1'), p(1.25, 10, 0.125)],
  // https://aistudio.google.com/docs/pricing (text rates, prompts up to 200K; Google bills no cache write).
  // 3.6 and 3.8 Flash are introductory prices through 2026-12-31; they double on 2027-01-01.
  [/gemini-3\.1-pro/, p(2, 12, 0.2)],
  [/gemini-3\.[68]-flash/, p(0.75, 3.75, 0.075)],
  [/gemini-3-flash/, p(0.5, 3, 0.05)],
  [/gemini-3\.5-flash-lite/, p(0.3, 2.5, 0.03)],
  [/gemini-3\.1-flash-lite/, p(0.25, 1.5, 0.025)],
  [/gemini-2\.5-flash-lite/, p(0.1, 0.4, 0.01)],
];

/** Price per million tokens for a model id, or null when no known family matches. */
export function priceFor(model) {
  if (typeof model !== 'string') return null;
  return PRICES.find(([re]) => re.test(model))?.[1] ?? null;
}

const sum = s => s.input + s.output + s.cacheRead + s.cacheWrite;

/** Estimated list-price cost. Tokens of unpriced or split-less models count in totalTokens only. Null when nothing is priced. */
export function estimateCost(models) {
  let usd = 0;
  let pricedTokens = 0;
  let totalTokens = 0;
  for (const { model, split, tokens: all } of models) {
    const splitTokens = split ? sum(split) : 0;
    totalTokens += Math.max(all ?? 0, splitTokens);
    const price = split && priceFor(model);
    if (!price) continue;
    pricedTokens += splitTokens;
    usd += (split.input * price.input + split.output * price.output + split.cacheRead * price.cacheRead + split.cacheWrite * price.cacheWrite) / 1e6;
  }
  return pricedTokens > 0 ? { usd, pricedTokens, totalTokens } : null;
}
