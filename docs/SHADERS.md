# Shaders — a fixed set, looks as data

*Answers: how many shaders may this project have, and how does a new thing get drawn without a new one?*

Shader counts spiral when every material is its own shader: each look, each flag (double-sided, alpha test, clear
coat), each vertex layout and each shadow variant compiles again, and every compile is a stall. Budgets only slow
the spiral. The owner's rule (2026-12-04) is to **parameterize instead of budgeting**: a project draws with a small,
fixed set of shaders, ideally under ten, and everything that differs between things is data.

Measured when the rule was set (a village of 20 looks and 244 objects, WebGPU on a desktop GPU): one material per
look built **41 shaders** (21 material, 20 shadow) and drew a frame in **5.9 ms** with 489 draws; one parameterized
surface shader built **2** (1 material, 1 shadow) and drew it in **3.1 ms** with 83 draws.

## The rules

1. **One shader per job, not per look.** The usual set: *surface* (every solid thing), *ground* (terrain and water),
   *blended* (what must be sorted: glass, smoke), *depth* (shadows), *sky*, and the post chain (*blur*, *AO*,
   *composite*). A project names its set in its seam index, and lists each shader with what it draws.
2. **A new thing is data, never a material.** What a thing looks like is a **row of a look table** (a data texture
   the shader reads by number: colour, roughness, metal, clear coat, sheen, emissive, alpha cut, a picture layer,
   pattern layers). Patterns are opcode-and-numbers layers the shader runs in a loop. Pictures are **layers of one
   array texture**. Skeletons are **frames of one pose atlas**. Per-instance colours are **rows of one palette**.
   Placement, tint, pose and opacity are **instance attributes**.
3. **One vertex layout for every draw.** The attributes a mesh carries key the shader, so every mesh the surface
   draws carries the same ones: what a piece lacks is filled with a neutral value when it is built. Interleave
   vertex attributes in one buffer and instance attributes in another (WebGPU allows 8 vertex buffers and 16
   attributes a draw: count them, and say in the layout's doc comment how many are left).
4. **Never fork a shader with a material flag.** Each of these is a second shader, so each has its data form:
   - double-sided → the back faces as triangles of their own (normals turned, an inside colour if wanted);
   - clear coat, sheen, emission → always on, amount 0 by default;
   - alpha test → a mask node whose cut is a look number (0: nothing is cut);
   - fading in and out → a screen-space dither against a per-instance opacity, never a transparent, sorted draw;
   - a skinned and a rigid version → one skinning path, weights 0 meaning rigid.
5. **Shared shader code lives in one shared package.** Two games, or a game and a character library, never keep
   their own copy of the surface; a library that draws (crowds, vegetation) draws through the game's surface
   instead of shipping materials of its own.
6. **A new shader is the owner's decision**, recorded in the decision ledger with the measurement that justified it.

## How it is held

- **A guard bans making materials outside the shader modules** (a banned pattern such as `new …Material` /
  `create…Material`, allowed only in the files that own the set). A new material elsewhere goes red in the gate.
- **A slow check opens the real view** where most is in sight, counts the node builds the renderer made, and fails
  on a shader outside the named set or one shader built twice alike (the usual sign of a layout or flag fork).
  Browser checks are slow: keep it out of the fast tier, under its own time budget.
- **Measure on a real GPU.** A software rasterizer runs every branch of every pixel, so an übershader looks slower
  there than it is; count shaders anywhere, but time frames on hardware, each frame timed until the GPU has finished
  it (not by the screen's refresh).

## Traps (each cost real time)

- **A node first read inside a branch is declared there.** In a node-graph shader language, a value first read
  inside an `If` is declared inside it; a later read outside (the lighting's normal) sees it unset wherever the
  branch did not run: no sun on every look without that layer. Read such nodes into a variable before the loop.
- **The shadow pass borrows only the position node.** It draws with a material of its own; skinning and placement
  done anywhere else leave the casters at the origin. Pose and place in the position node.
- **Derivatives outside every branch.** Screen-space derivatives (and implicit-mip texture reads) inside
  non-uniform control flow are invalid in WGSL; take them before the branch.
- **A growing table swaps its texture.** When an atlas or array texture fills and is rebuilt larger, every texture
  node reading it must follow (set the base node's value); a node cloned from the base reads through it.
