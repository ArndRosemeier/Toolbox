# `seams`: a second copy fails the type check

The finders beside this tool look for copies that already exist. This one keeps a copy
from coming back once it has been merged into one place.

Private members and types come first: state that only its owner can reach needs no tool.
Some copies no type can catch. An easing curve is only arithmetic, a random number
generator a few shifts, a colour conversion one constant. For those the project lists the
**seam** in `seams.json`, and code that spells it out anywhere but in its home fails with
the file, the line and what to use instead.

```json
{
  "src": ["packages", "apps"],
  "seams": [
    {
      "what": "an easing curve",
      "instead": "smoothstep from @scope/core",
      "code": ["(3 - 2 * _)"],
      "home": ["packages/core/src/math.ts"]
    }
  ]
}
```

- `code`: how a copy reads. It is compared token by token, so spaces, line breaks, `3.0`
  or `3`, `0x6D2B79F5` or `0x6d2b79f5` make no difference. `_` stands for any one token.
  Pick what no other code would hold: the odd constant, not a common expression.
- `home`: files, or folders with a `/` at the end, from the root. A home that is not
  there fails too, because a seam whose file moved would guard nothing.
- Comments and strings are not looked at, shader code in template strings included.
- Where a second place is right, say why, on the line or in the comment just above:
  `// seam-ok: <why>`. A mark without a reason does not count.

Run it with the type check, so a copy stops the work the way a type error does:

```json
"typecheck": "tsc --noEmit && node tools/seams/check-seams.mjs"
```

It reads `.ts`, `.tsx`, `.js`, `.jsx` and their module forms, skips `node_modules`,
`dist*`, hidden folders and `.d.ts`, and takes well under a second on a few hundred files.
A Rust project does the same in its `build.rs`, where `cargo::error=` stops the compiler.

Unlike the finders this is a **judge**: exit `1` on a copy, `0` when there is none.
