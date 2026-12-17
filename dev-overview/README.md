# Development overview

One private page that shows every project of one person: version on main, merges on a
seven-day timeline, CI (where a repo still runs checks on GitHub; tests run before the merge since 2026-12-17), open pull requests, threads (what needs the owner first), what waits on
the owner, health numbers and milestones, and a library of the pictures, pages, docs and sounds
made along the way.

The page is a claude.ai artifact with its own small database (the artifact `db` capability).
Claude sessions fill it. **Nothing runs on a schedule**: a project's card is refreshed right after
a merge to its main branch, and threads add or clear their own lines when something changes.

## Files

| File | What it is |
| --- | --- |
| `page/index.html`, `page/img/` | The page. Publish both as one artifact, then declare `{db:{}, user:{}, desktop:{}, files:{project:"<Claude Code project id>"}}`. `files` feeds "Pictures from the work": every picture in that project's shared folder, read on demand (nothing copied). Leave it out where there is no project. |
| `page/img/README.md` | The prompts that made the background pictures (Meta Muse via OpenRouter). |
| `collect.mjs` | Gathers one repo's card from GitHub with the `gh` CLI and prints the document to write. |

## The data (collections in the page's database)

| Path | Written by | Fields |
| --- | --- | --- |
| `projects/<repo name, lower case>` | the update after a merge (`collect.mjs`) | `id, name, repo, version, movedAt, ci {state green/red/running/none, seconds, at, url}, testSeconds, budgetSeconds, stats [[label, value]] (≤3), milestone {name, done, total}, changes [{version, date, lines}], merges [{at, title}] (newest 10), mergeTimes [unix s] (7 days), openPrs [{title, url, at}]` |
| `threads/<thread id>` | each thread, when it starts, blocks, is ready to try, and ends | `project, title, state (working, blocked, review_ready, done), at, url` |
| `waits/<short slug>` | a thread that needs the owner; deleted when answered. The page shows only those from the last 24 hours (owner, 2026-12-17: an older one did not need him) | `project, title, detail, at, url` |
| `library/<short slug>` | a thread that made a picture set, page, doc or sound page | `project, kind (Pictures, Pages, Docs, Sounds), title, at, url` (a `/mnt/project-files/...` path also works: a picture opens in the page's viewer, a folder in "Pictures from the work") |

`project` is the id of a `projects/` document. Times are ISO 8601 UTC. Links must start with
`https://` (or, for the library, `/mnt/project-files/`); the page shows anything else as plain text.

## STATUS.json (optional, in a repo's root)

What only the project knows. The merging thread updates it in the same pull request when a number
changed.

```json
{
  "milestone": { "name": "Alpha", "done": 6, "total": 7 },
  "stats": [["fps in town", "118"], ["hitches", "0"], ["clipping", "0"]],
  "testSeconds": 98,
  "budgetSeconds": 120
}
```

All fields are optional; `version` and `name` override what `collect.mjs` finds. A file with a
wrong shape stops `collect.mjs` with an error naming the field.

## The update after a merge

1. Run `node <Toolbox>/dev-overview/collect.mjs <owner>/<repo>` (get the file from this repo if
   the session lacks it). It prints `{"path": ..., "data": ...}`.
2. `db_get` that path on the overview artifact for its version, then `db_write` one op:
   `{"op": "set", "path": <path>, "data": <data>, "ifVersion": <version>}` (no `ifVersion` when the
   document does not exist yet).
3. Set the thread's own `threads/<id>` state, and delete any `waits/` line it has resolved.

This is mechanical, so a small model does it well: hand steps 1 and 2 to a helper agent on
Haiku with the artifact slug and the repo. The merging thread keeps the judgment calls
(STATUS.json, the waits, the library).
