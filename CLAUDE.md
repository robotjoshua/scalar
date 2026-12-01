# SCALAR — notes for Claude Code

Bob's vector-glow arcade game: eat what's smaller, outgrow what hunts you, quark → galaxy (14 scales), then loop back harder.
Bob is a designer more than a coder: show visual results (screenshots/PNGs), keep explanations short, avoid realistic imagery (abstract wireframe style). He plays on an iPhone, mostly from the home screen.

## Branches
- `main`: v1, single `index.html` (canvas 2D). It's what Bob's home-screen icon points at. Leave it alone until v2 is approved, then merge.
- `v2` (active): Vite project, WebGL2 renderer, modules. Build output `docs/index.html` is committed so it can be played via
  `https://raw.githack.com/robotjoshua/scalar/<commit>/docs/index.html` (pin the commit to dodge CDN caching).

## Layout
- `src/engine/gl.js`: GPU renderer. `VCtx` imitates the canvas API (paths, arcs, dashes, radial gradients) and batches strokes into line quads (per-path depth so joints don't double-brighten) and fills into gradient triangles. 4× MSAA, 2-level bloom, vignette/tints in the composite pass. `createGfx()` runs a startup self-test and falls back to canvas 2D on any failure, including a context lost at start or mid-game, and swaps back when it's restored. `?canvas2d` forces the fallback; `?debug` shows renderer status, GPU and user agent on screen.
- `src/render/forms.js`: drawMesh + CUSTOM painters (strings = quark hero, amoeba with orbiting silica, polyp = organism, basketstar = lattice, serpent = feathered serpent, cyclone = vortex, flytrap = swarm's predator, corona). Organic forms project through `projector()` so they turn in depth; mesh modes `disk` (galaxy, black hole: precessing tilt) and `head` (tori: roll about the heading); `EXTRA` adds the galaxy's satellite and the black hole's jets. Food and pieces turn in 3D through `TiltPath` (HUD icons only rock). Shared draw state is `R.ctx` / `R.LW`. Also `FOOD` / `drawFood()`: one hand-drawn food per scale in the polyp's petal language (gluon bud, neutrino seed, photon pod, sprout, vesicle, cilia tuft, blossom, maple key, frost fern, feather, dandelion seed, droplet, flare petal, spiral bud). Keep each food distinct from that scale's recipe pieces (ORGANISM food is a maple key because the leaf is a piece). Food off screen is culled in `drawWorld`. Recipe pieces use the same language (`PIECE_PAINT` / `drawPiece()`): each piece differs in shape from the others in its recipe and from its scale's food; anything without a painter falls back to its mesh.
- `src/boss.js`: the four boss archetypes (spawner, chaser, turret, devourer; `TIERS[i].boss` picks one per scale), their weak points (`wpPos`/`wpOpen`), drawing, and `bossBox()` for the boss camera, which frames boss + player below the HUD (no whole-arena zoom-out). game.js passes live state in through `G`.
- `src/geom/meshes.js`: mesh library + `mat()`. `src/data.js`: TIERS, FORMS, PIECE, WEAPONS, BOOSTS, MUTS, HZ, BOSS_NAMES. `src/audio/music.js`: Mus.
- `src/input/pad.js`: Gamepad API (standard mapping, radial deadzone, rumble). `padInput()` in game.js handles button edges (dash, pause, menus via `menuKey`); sticks/triggers are read in `update()`. On-screen sticks hide while the pad is in use; any touch brings them back. Rumble follows the screen-shake setting (Safari has no rumble).
- `src/game.js`: state, update, input (listeners on the `#ui` overlay canvas), render. The world draws on the GPU (`gfx.V`); HUD, menus and text draw on the 2D overlay (`gfx.U`).
- `test/forms.html` (via `npm run dev`): every form on GPU vs canvas, side by side. `test/food.html`: every food, large and at play size, next to the old mote. `test/pieces.html`: every recipe piece at large, field and HUD size, next to its scale's food.

## Workflow
`npm install`, `npm run dev`, `npm run build` (→ docs/). Bump `VERSION` in `public/sw.js` on every release. Commit `docs/`.
Debug keys: Shift+N grow to goal (boss), Shift+K kill boss, Shift+G +mass, Shift+B cycle boosts, Shift+L lose a life.
Stakes: a run has 3 lives (pips under the level name). A hit at minimum size costs one and restarts the scale at the score it started with; at 0 the run card opens and the saved run is deleted. `saveRun` stores lives and run time (old saves load with 3). LEVELS starts practice: no lives lost, no best, no saved run. Best is saved on level-up, game over, quit and pagehide. A 1.6 s level-end card (`levelClear`) runs before EVOLVE. Difficulty per scale (goal, hunter cap, peaks and breathers) is a table in `data.js`; first-run labels (EAT / AVOID / COLLECT) are `tutDraw` in game.js. `?tier=n` (and `?loop=n`) starts a practice run at that scale without touching the save, best or unlocks. Music: each scale has its own entry in the `SCALES` table in `music.js`, plus `Mus.boss(on, quiet)`, the flip and kill stingers, and a pitch-up per loop. `test/audio.html` plays or renders each scale's score. `window.__scalar.info()` / `.perf()` / `.renderer` / `.note()` for tests.
Headless check (Playwright Chromium with `--use-angle=swiftshader --enable-unsafe-swiftshader`): play all 14 levels by polling `__scalar.info()` (state `mutate` → Enter), expect tier progression 0..13 then loop 2 with no page errors. Swiftshader frame rate is meaningless; JS render time should stay around 4 ms.

## Open issues
1. **On Bob's iPhone the GPU path fails at start**: "shaderSource must be an instance of WebGLShader", i.e. createShader returned null because the context was lost at birth. The game now falls back to 2D and retries. 2026-12-01: fixed a likely trigger (every iOS resize event rebuilt ~70 MB of GPU buffers even at the same size, which can get Safari's GPU process killed); retries now also run on each tap and on returning to the foreground (max 8); `?debug` shows Safari's own `webglcontextcreationerror` message plus loss/retry counts. Not yet confirmed on the device. Theory: Safari blocked WebGL for raw.githack.com after an earlier GPU reset. To test, compare `?debug` on raw.githack.com vs rawcdn.githack.com (full SHA) vs GitHub Pages. If the GPU fails on every host, look for an iOS-Metal issue in the GL code (MSAA depth renderbuffer, flat varyings, `discard` + depth).
2. GitHub Pages isn't enabled (Bob must do it in repo Settings → Pages: branch v2 or main, folder /docs or root).
3. Merge v2 → main once Bob approves, so the home-screen app updates (it works offline after one online launch).
4. Old Continue saves may resume one level off (the level list changed). On Quark, the red danger tint clashes with the tier colour.
5. Audio (2026-12-01): `Mus` now resumes the AudioContext on every pointerup/touchend/click (iOS ignores pointerdown as a gesture), recovers after calls or backgrounding, sets `navigator.audioSession.type = 'playback'` (plays with the silent switch on and pauses other apps' music), skips missed beats instead of bursting them, and rate-limits each SFX. Not yet confirmed on the device.
6. Balance hasn't been tested on a device. Start speed was just lowered (340 → ~400 as you grow).

## Roadmap Bob agreed to
1. ✅ WebGL renderer + modules. 2. Playtesting & balance. 3. Style guide + real audio. 4. Content depth. 5. Native app shipping.
Recent asks: new quark hero (strings), polyp replacing the tadpole, boss camera framing the whole arena, slower start, weapon VFX overhaul.

## Commits
Author `robotjoshua <147077169+robotjoshua@users.noreply.github.com>`.
