// Word statistics of one prompt. Only counts and content words leave this module; terms live in memory only.

const list = text => text.split(/\s+/).filter(Boolean);

export const STOP_WORDS = new Set(list(`
  the and for are but not you your yours all any can could would should shall will may might must did does doing done
  was were being have has had having this that these those there here then than them they their what which who whom
  whose when where why how with without from into onto over under about after before above below again also just only
  very more most some such own same too its our out off both each few other another been get got gets make makes let
  lets use used using want need needs like one two see look sure yes okay ask please pls thanks thank thx
  merci stp svp aujourd hui
  les des une est sont pas pour que qui quoi quel quelle dans sur avec sans vous nous tout tous toute toutes mais ont
  aux ces ses son sa mon ton leur leurs plus moins très tres comme fait fais faire faut peux peut peuvent veux veut
  voudrais pourrais pourriez aussi alors donc car dont ici cela ceci tes mes vos nos elle elles ils eux lui
  être etre avoir suis sommes êtes etes avez avons ai as été
  bien oui non par etc peu deux don didn doesn isn wasn aren won couldn wouldn shouldn hasn haven hadn weren
`));

const CODE_WORDS = new Set(list(`
  const let var function return import export null true false undefined src http https www json html css
`));

// Tokens holding a path separator or a URL are dropped; split on whitespace (a regex here backtracks quadratically).
// Claude Code placeholders such as [Image #1] and [Pasted text #2 +80 lines]; bounded so it stays linear.
const PLACEHOLDER = /\[[^\]\n]{0,80}#\d+[^\]\n]{0,80}\]/g;
const isNoise = token => /[/\\]/.test(token);
const WORD = /\p{L}+/gu;

/**
 * Counts the words of a prompt and extracts its content words.
 * @param {string} text
 * @returns {{ words: number, oneWord: boolean, terms: string[] }}
 */
export function wordStats(text) {
  const found = list(String(text ?? '').replace(PLACEHOLDER, ' ')).filter(t => !isNoise(t)).join(' ').match(WORD) ?? [];
  const terms = found
    .map(w => w.toLowerCase())
    .filter(w => w.length >= 3 && !STOP_WORDS.has(w) && !CODE_WORDS.has(w));
  return { words: found.length, oneWord: found.length === 1, terms };
}

/** Word fields to spread onto a prompt event: none when the text holds no words, so averages skip it. */
export function promptWords(text) {
  const stats = wordStats(text);
  return stats.words > 0 ? stats : {};
}
