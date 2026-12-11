import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { readJsonl } from '../skills/ai-year-in-review/scripts/events.mjs';

const tmp = (name, data) => {
  const path = join(mkdtempSync(join(tmpdir(), 'ev-')), name);
  writeFileSync(path, data);
  return path;
};
const all = async (path, warn) => {
  const out = [];
  for await (const row of readJsonl(path, warn)) out.push(row);
  return out;
};

test('readJsonl: U+2028/U+2029 inside a line do not split it; CRLF and trailing partial line handled', async () => {
  const path = tmp('a.jsonl', '{"t":"a b c"}\r\n\r\n{"t":2}\n{"t":3}');
  assert.deepEqual(await all(path), [{ t: 'a b c' }, { t: 2 }, { t: 3 }]);
});

test('readJsonl: multi-byte characters survive any chunk boundary, gz works', async () => {
  const rows = Array.from({ length: 20000 }, (_, i) => JSON.stringify({ i, s: 'héllo 日本語 ' }));
  const got = await all(tmp('b.jsonl.gz', gzipSync(rows.join('\n'))));
  assert.equal(got.length, 20000);
  assert.equal(got[19999].s, 'héllo 日本語 ');
});

test('readJsonl: missing file and corrupt gzip reject instead of crashing the process', async () => {
  await assert.rejects(all(join(tmpdir(), 'ev-nope', 'x.jsonl')), { code: 'ENOENT' });
  await assert.rejects(all(tmp('c.jsonl.gz', 'not gzip data')));
});

test('readJsonl: broken lines are counted in a warning', async () => {
  const warnings = [];
  assert.deepEqual(await all(tmp('d.jsonl', '{"a":1}\n{oops\n'), m => warnings.push(m)), [{ a: 1 }]);
  assert.equal(warnings.length, 1);
});
