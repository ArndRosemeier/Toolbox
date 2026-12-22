// The development overview's collector: the pure parts (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChangelog, plain, checkStatus, ciSummary, firstParent, commitTitle, ghAll } from '../dev-overview/collect.mjs';

test('dev-overview: changelog headings and first bullets', () => {
  const md = '# Changelog\n\nintro\n\n## 0.196 (2026-12-10)\n- **A top bar** for every window.\n- second\n\n## 0.195 (2026-12-09)\n- Rifts\n\n## 0.194 - 2026-12-08\n* Augments\n\n## 0.193\n- old\n';
  const c = parseChangelog(md);
  assert.deepEqual(c.map((e) => [e.version, e.date]), [['0.196', '2026-12-10'], ['0.195', '2026-12-09'], ['0.194', '2026-12-08']]);
  assert.deepEqual(c[0].lines, ['A top bar for every window.', 'second']);
  assert.deepEqual(parseChangelog(null), []);
});

test('dev-overview: plain lines lose markdown and stop at a sentence', () => {
  assert.equal(plain('**Bold** `code` and [a link](https://x) here. More words follow after this one.'), 'Bold code and a link here. More words follow after this one.');
  assert.equal(plain('x'.repeat(200)).length, 160);
});

test('dev-overview: STATUS.json shape is checked loudly', () => {
  assert.deepEqual(checkStatus({ stats: [['fps', '60']] }), { stats: [['fps', '60']] });
  assert.throws(() => checkStatus([]), /not an object/);
  assert.throws(() => checkStatus({ milestone: { name: 'A', done: 1 } }), /milestone/);
  assert.throws(() => checkStatus({ stats: [['a', 1], ['b', 2], ['c', 3], ['d', 4]] }), /at most 3/);
  assert.throws(() => checkStatus({ testSeconds: '9' }), /testSeconds/);
});

test('dev-overview: CI state from the newest commit, deploys left out', () => {
  const run = (o) => ({ head_sha: 'a', event: 'push', name: 'ci', status: 'completed', conclusion: 'success', created_at: '2026-01-01T00:00:00Z', run_started_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:01:30Z', html_url: 'https://x', ...o });
  assert.equal(ciSummary([]).state, 'none');
  assert.deepEqual(ciSummary([run({}), run({ name: 'Pages', updated_at: '2026-01-01T00:09:00Z' })]).seconds, 90);
  assert.equal(ciSummary([run({ status: 'in_progress', conclusion: null })]).state, 'running');
  assert.equal(ciSummary([run({ conclusion: 'failure' }), run({ head_sha: 'b', conclusion: 'failure' })]).state, 'red');
  assert.equal(ciSummary([run({}), run({ head_sha: 'b', conclusion: 'failure' })]).state, 'green');
  // Tests run before the merge: a head with no check runs (only a deploy) shows none, not an old state.
  assert.equal(ciSummary([run({ head_sha: 'b' })], 'a').state, 'none');
  assert.equal(ciSummary([run({ name: 'Pages' })], 'a').state, 'none');
});

test('dev-overview: main history follows first parents; merge commits show the PR title', () => {
  const c = (sha, ...p) => ({ sha, parents: p.map((x) => ({ sha: x })) });
  assert.deepEqual(firstParent([c('m', 'a', 'b'), c('b', 'a'), c('a', 'z')]).map((x) => x.sha), ['m', 'a']);
  assert.equal(commitTitle('Merge pull request #3 from me/branch\n\nRust client: boxed transports'), 'Rust client: boxed transports');
  assert.equal(commitTitle('0.196: top bar (#142)\n\nbody'), '0.196: top bar (#142)');
});

test('dev-overview: a list longer than one page comes whole', () => {
  const asked = [];
  const get = (p) => { asked.push(p); return Array.from({ length: asked.length < 3 ? 100 : 7 }, (_, i) => i); };
  assert.equal(ghAll('repos/a/b/commits?sha=main', get).length, 207);
  assert.deepEqual(asked.slice(-1), ['repos/a/b/commits?sha=main&per_page=100&page=3']);
});
