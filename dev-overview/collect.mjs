#!/usr/bin/env node
// Development overview: gather one project's state from GitHub into the document
// the overview page shows (db path `projects/<id>`). Dependency-free; needs the `gh` CLI.
//
//   node dev-overview/collect.mjs <owner>/<repo> [--name "Shown name"] [--days 7]
//
// Prints {"path": "projects/<id>", "data": {...}} on stdout. The caller writes it to the
// page's database (see dev-overview/README.md). Every failure is loud: a missing file is
// fine (a repo without CHANGELOG has no changes to show), a failing gh call is not.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function gh(path) {
  const out = execFileSync('gh', ['api', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out);
}

/** Every entry of a list GitHub hands out 100 at a time (`path` without `per_page` and `page`). */
export function ghAll(path, get = gh) {
  const out = [];
  for (let page = 1; ; page++) {
    const some = get(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    out.push(...some);
    if (some.length < 100) return out;
  }
}

/** A file on the default branch, or null when it does not exist (404). Other errors throw. */
export function fileOrNull(repo, path, ref) {
  try {
    const f = gh(`repos/${repo}/contents/${path}?ref=${ref}`);
    // Past 1 MB GitHub leaves the text out and says so here.
    if (f.encoding !== 'base64') throw new Error(`${repo}/${path} is too large to read this way (${f.size} bytes)`);
    return Buffer.from(f.content, 'base64').toString('utf8');
  } catch (e) {
    if (String(e.stderr || e.message).includes('404')) return null;
    throw e;
  }
}

/** The newest changelog entries: [{version, date, lines}] from "## 0.195 (2026-12-10)" headings. */
export function parseChangelog(text, max = 3) {
  if (!text) return [];
  const out = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const h = line.match(/^##\s+v?([0-9][\w.\-]*)\s*(?:\(([^)]*)\)|[-–—]\s*(\S+))?/);
    if (h) {
      if (out.length >= max) break;
      cur = { version: h[1], date: h[2] || h[3] || '', lines: [] };
      out.push(cur);
      continue;
    }
    const b = line.match(/^\s*[-*]\s+(.*)/);
    if (cur && b && cur.lines.length < 3) cur.lines.push(plain(b[1]));
  }
  return out;
}

/** Markdown to one plain short line: no bold, code ticks or links; cut at the first sentence end past 40 chars. */
export function plain(s, max = 160) {
  let t = s.replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
  const stop = t.slice(40).search(/[.!?](\s|$)/);
  if (stop >= 0) t = t.slice(0, 40 + stop + 1);
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

/** STATUS.json: optional, but when present it must have the documented shape. */
export function checkStatus(s) {
  const bad = (m) => { throw new Error(`STATUS.json: ${m}`); };
  if (typeof s !== 'object' || s === null || Array.isArray(s)) bad('not an object');
  if (s.milestone !== undefined) {
    const m = s.milestone;
    if (typeof m.name !== 'string' || !Number.isFinite(m.done) || !Number.isFinite(m.total) || m.total <= 0) bad('milestone needs name, done, total');
  }
  if (s.stats !== undefined) {
    if (!Array.isArray(s.stats) || s.stats.some((x) => !Array.isArray(x) || x.length !== 2)) bad('stats is a list of [label, value]');
    if (s.stats.length > 3) bad('at most 3 stats');
  }
  for (const k of ['testSeconds', 'budgetSeconds']) if (s[k] !== undefined && !Number.isFinite(s[k])) bad(`${k} is a number`);
  return s;
}

/**
 * CI on main's head commit: one state for all its workflows, and the longest run. Since
 * 2026-12-17 the tests run before the merge, not on GitHub, so a head without check runs is
 * 'none' (an older commit's runs would show a state that is no longer true).
 */
export function ciSummary(runs, headSha = runs[0] && runs[0].head_sha) {
  // Deploys, releases and runs started by hand are not the check of a push: leave them out.
  const use = runs.filter((r) => r.head_sha === headSha && r.event !== 'workflow_dispatch' && !/pages|deploy|release|publish/i.test(r.name));
  if (!use.length) return { state: 'none' };
  let state = 'green';
  if (use.some((r) => r.status !== 'completed')) state = 'running';
  else if (use.some((r) => !['success', 'skipped', 'neutral'].includes(r.conclusion))) state = 'red';
  const secs = use.map((r) => (Date.parse(r.updated_at) - Date.parse(r.run_started_at || r.created_at)) / 1000);
  return { state, seconds: Math.round(Math.max(...secs)), at: use[0].created_at, url: use[0].html_url };
}

/** A commit's headline; for a merge commit, the pull request's title on its following lines. */
export function commitTitle(message) {
  const lines = message.split('\n').map((l) => l.trim()).filter(Boolean);
  const first = /^Merge (pull request|branch)/.test(lines[0] || '') && lines[1] ? lines[1] : lines[0] || '';
  return plain(first, 70);
}

/** Main's own history: follow first parents from the head, so commits of merged branches don't count. */
export function firstParent(commits) {
  const bySha = new Map(commits.map((c) => [c.sha, c]));
  const out = [];
  for (let c = commits[0]; c; c = c.parents && c.parents[0] ? bySha.get(c.parents[0].sha) : undefined) out.push(c);
  return out;
}

/** The latest release tag, or null when the repo has no releases. */
export function latestRelease(repo) {
  try {
    return gh(`repos/${repo}/releases/latest`).tag_name.replace(/^v/, '');
  } catch (e) {
    if (String(e.stderr || e.message).includes('404')) return null;
    throw e;
  }
}

export function collect(repo, { name, days = 7 } = {}) {
  const info = gh(`repos/${repo}`);
  const ref = info.default_branch;
  const id = repo.split('/')[1].toLowerCase();
  const statusText = fileOrNull(repo, 'STATUS.json', ref);
  const status = statusText ? checkStatus(JSON.parse(statusText)) : {};
  const changes = parseChangelog(fileOrNull(repo, 'CHANGELOG.md', ref));
  // Version: STATUS.json, VERSION, the newest changelog heading, package.json, the latest release.
  let version = status.version || (fileOrNull(repo, 'VERSION', ref) || '').trim() || (changes[0] && changes[0].version);
  if (!version) { const pkg = fileOrNull(repo, 'package.json', ref); version = pkg ? JSON.parse(pkg).version : null; }
  if (!version) version = latestRelease(repo);
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const commits = firstParent(ghAll(`repos/${repo}/commits?sha=${ref}&since=${since}`));
  // The timeline needs every merge's time (unix seconds); titles only for the newest ten (keeps the document small).
  const merges = commits.slice(0, 10).map((c) => ({ at: c.commit.committer.date, title: commitTitle(c.commit.message) }));
  const mergeTimes = commits.map((c) => Math.round(Date.parse(c.commit.committer.date) / 1000));
  const last = commits[0] || gh(`repos/${repo}/commits?sha=${ref}&per_page=1`)[0];
  const runs = gh(`repos/${repo}/actions/runs?branch=${ref}&per_page=20`).workflow_runs;
  const prs = ghAll(`repos/${repo}/pulls?state=open`);
  return {
    path: `projects/${id}`,
    data: {
      id,
      name: name || status.name || info.name,
      repo: info.html_url,
      version: version || ref,
      movedAt: last ? last.commit.committer.date : null,
      ci: ciSummary(runs, last && last.sha),
      testSeconds: status.testSeconds ?? null,
      budgetSeconds: status.budgetSeconds ?? 120,
      stats: status.stats || [],
      milestone: status.milestone || null,
      changes,
      merges,
      mergeTimes,
      openPrs: prs.map((p) => ({ title: p.title, url: p.html_url, at: p.created_at })).slice(0, 20),
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const repo = args.find((a) => /^[\w.-]+\/[\w.-]+$/.test(a));
  if (!repo) {
    console.error('usage: node dev-overview/collect.mjs <owner>/<repo> [--name "Shown name"] [--days 7]');
    process.exit(2);
  }
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const doc = collect(repo, { name: opt('--name'), days: Number(opt('--days') || 7) });
  process.stdout.write(JSON.stringify(doc) + '\n');
}
