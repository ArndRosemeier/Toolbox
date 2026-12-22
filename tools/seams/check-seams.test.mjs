import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copiesIn, readSeams } from './check-seams.mjs';

const TOOL = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-seams.mjs');
const EASE = { what: 'an easing curve', instead: 'smoothstep from src/math.ts', code: ['(3 - 2 * _)'], home: ['src/math.ts'] };

function project(files, seams = [EASE]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'seams-'));
  const all = { 'src/math.ts': 'export const s = (t: number) => t * t * (3 - 2 * t);\n', ...files };
  all['seams.json'] = JSON.stringify({ src: ['src'], seams });
  for (const [name, body] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), body);
  }
  return root;
}
const run = (root) => spawnSync(process.execPath, [TOOL, '--root', root], { encoding: 'utf8' });
const lines = (text, ...code) =>
  copiesIn(text, readSeams(path.join(project({}, [{ ...EASE, code }]), 'seams.json')).seams).map((c) => c.line);

test('a copy outside its home fails and names what to use', () => {
  const r = run(project({ 'src/a/b.ts': 'const x = 1;\nconst e = u * u * (3.0 - 2.0 * u);\n' }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /src\/a\/b\.ts:2: an easing curve has one home: use smoothstep from src\/math\.ts/);
});

test('without a copy it passes and says how much it read', () => {
  const r = run(project({ 'src/node_modules/x/i.js': 'a * (3 - 2 * a)', 'src/a.ts': 'export {};\n' }));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 things with one home, no copy in 2 files/);
});

test('a copy is found however it is spelled', () => {
  assert.deepEqual(lines('f(0X6D2B79F5);\n g(1831565813)', '0x6d2b79f5', '1_831_565_813'), [1, 2]);
  assert.deepEqual(lines('t*t*( 3.0\n - 2.*t )', '(3 - 2 * _)'), [1]);
});

test('comments, strings and expressions are not code, but what a template holds is', () => {
  const code = '(3 - 2 * _)';
  assert.deepEqual(lines("// (3 - 2 * t)\n/* (3 - 2 * t) */ 'it\\'s (3 - 2 * t)'; `f = (3.0 - 2.0 * t);`", code), []);
  assert.deepEqual(lines('const r = /[/"\'`]/g;\nconst e = (3 - 2 * t);', code), [2]);
  assert.deepEqual(lines('const h = a / b;\nconst s = `x${ { v: (3 - 2 * t) }.v } it\'s`;\nconst e = (3 - 2 * t);', code), [2, 3]);
});

test('an exception needs a reason', () => {
  const code = '(3 - 2 * _)';
  assert.deepEqual(lines('a(3 - 2 * t); // seam-ok: another curve\nb(3 - 2 * t);', code), [2]);
  assert.deepEqual(lines('// seam-ok: another curve\na(3 - 2 * t);\nb(3 - 2 * t);', code), [3]);
  assert.deepEqual(lines('a(3 - 2 * t); // seam-ok:', code), [1]);
});

test('a seam that could guard nothing is an error', () => {
  const lost = run(project({}, [{ ...EASE, home: ['src/moved.ts'] }]));
  assert.equal(lost.status, 1);
  assert.match(lost.stderr, /src\/moved\.ts, the home of an easing curve, is not there/);
  assert.throws(() => lines('x', '_ + 1'), /starts with a token of its own/);
  assert.throws(() => lines('x', '// nothing'), /starts with a token of its own/);
});
