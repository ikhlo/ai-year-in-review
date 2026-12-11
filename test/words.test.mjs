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
test('apostrophes and contractions split like hyphens', () => {
  const t = wordStats("J'ai lancé l'application, don’t worry it's fine").terms;
  for (const w of ['application', 'lancé', 'worry', 'fine']) assert.ok(t.includes(w), w);
  assert.ok(t.every(w => !/['’]/.test(w)));
  assert.ok(!t.includes('don'));
});
test('a huge single token is not quadratic', () => {
  const start = performance.now();
  wordStats('a'.repeat(80000));
  assert.ok(performance.now() - start < 100);
});
test('empty prompt has no words', () => {
  assert.deepEqual(wordStats(''), { words: 0, oneWord: false, terms: [] });
});
test('projectId ignores home prefix and trailing slash, no path in output', () => {
  assert.equal(projectId('/Users/a/Projects/foo/', '/Users/a'), projectId('/home/b/Projects/foo', '/home/b'));
  assert.match(projectId('/Users/a/Projects/foo', '/Users/a'), /^[0-9a-f]{12}$/);
  assert.equal(projectId('', '/Users/a'), undefined);
  assert.equal(projectId('C:\\Users\\a\\p', 'C:\\Users\\a'), projectId('/x/p', '/x'));
});

test('claude code placeholders are not words', () => {
  const t = wordStats('[Pasted text #1 +80 lines] fix the [Image #2] layout').terms;
  assert.deepEqual(t.sort(), ['fix', 'layout']);
});
