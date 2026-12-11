// API-list-price cost estimate from token splits. Prices are USD per million tokens, checked against the vendors' pages.
export const PRICES_CHECKED = '2026-12-11';

const p = (input, output, cacheRead, cacheWrite = input) => ({ input, output, cacheRead, cacheWrite });

// Most specific pattern first. Cache write is the 5-minute rate for Claude; OpenAI bills no cache write, so it equals input.
const PRICES = [
  // https://platform.claude.com/docs/en/about-claude/pricing
  [/claude-(fable|mythos)-5-2/, p(8, 40, 0.2, 10)],
  [/claude-(fable|mythos)-5-1/, p(10, 50, 0.25, 12.5)],
  [/claude-(fable|mythos)-5(?!-)/, p(10, 50, 1, 12.5)],
  [/claude-opus-5-5/, p(4, 20, 0.2, 5)],
  [/claude-opus-(5|4-[5-8])(?!-\d)/, p(5, 25, 0.5, 6.25)],
  [/claude-sonnet-5-5/, p(2, 10, 0.1, 2.5)],
  [/claude-sonnet-5(?!-\d)/, p(2, 10, 0.2, 2.5)],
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
  for (const { model, split } of models) {
    if (!split) continue;
    const tokens = sum(split);
    totalTokens += tokens;
    const price = priceFor(model);
    if (!price) continue;
    pricedTokens += tokens;
    usd += (split.input * price.input + split.output * price.output + split.cacheRead * price.cacheRead + split.cacheWrite * price.cacheWrite) / 1e6;
  }
  return pricedTokens > 0 ? { usd, pricedTokens, totalTokens } : null;
}
