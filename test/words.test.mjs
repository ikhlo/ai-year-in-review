import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wordStats } from '../skills/ai-year-in-review/scripts/words.mjs';
import { projectId } from '../skills/ai-year-in-review/scripts/events.mjs';

const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k]]));

test('terms drop stop words, short words, numbers, urls, paths, commands, code', () => {
  const t = wordStats('Please deploy the app to https://x.io and fix src/app.ts, then run /review 42 const').terms;
  assert.deepEqual(t.sort(), ['app', 'deploy', 'fix', 'run'].sort());
});
test('french accents kept, stop words removed', () => {
  assert.deepEqual(wordStats('Peux-tu déployer le serveur stp').terms.sort(), ['déployer', 'serveur'].sort());
});
test('one word prompt', () => {
  assert.deepEqual(pick(wordStats('  continue '), ['words', 'oneWord']), { words: 1, oneWord: true });
});
test('empty prompt has no words', () => {
  assert.deepEqual(wordStats(''), { words: 0, oneWord: false, terms: [] });
});
test('projectId ignores home prefix and trailing slash, no path in output', () => {
  assert.equal(projectId('/Users/a/Projects/foo/', '/Users/a'), projectId('/home/b/Projects/foo', '/home/b'));
  assert.match(projectId('/Users/a/Projects/foo', '/Users/a'), /^[0-9a-f]{12}$/);
  assert.equal(projectId('', '/Users/a'), undefined);
});
