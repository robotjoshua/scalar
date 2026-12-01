# SCALAR — notes for Claude Code

Bob's vector-glow arcade game: eat what's smaller, outgrow what hunts you, quark → galaxy (14 scales), then loop back harder.
Bob is a designer more than a coder: show visual results (screenshots/PNGs), keep explanations short, avoid realistic imagery (abstract wireframe style). He plays on an iPhone, mostly from the home screen.

## Branches
- `main`: v1, single `index.html` (canvas 2D). It's what Bob's home-screen icon points at. Leave it alone until v2 is approved, then merge.
- `v2` (active): Vite project, WebGL2 renderer, modules. Build output `docs/index.html` is committed so it can be played via
  `https://raw.githack.com/robotjoshua/scalar/<commit>/docs/index.html` (pin the commit to dodge CDN caching).

## Layout
- `src/engine/gl.js`: GPU renderer. `VCtx` imitates the canvas API (paths, arcs, dashes, radial gradients) and batches strokes into line quads (per-path depth so joints don't double-brighten) and fills into gradient triangles. 4× MSAA, 2-level bloom, vignette/tints in the composite pass. `createGfx()` runs a startup self-test and falls back to canvas 2D on any failure, including a context lost at start or mid-game, and swaps back when it's restored. `?canvas2d` forces the fallback; `?debug` shows renderer status, GPU and user agent on screen.
- `src/render/forms.js`: drawMesh + CUSTOM painters (strings = quark hero, amoeba, polyp = organism, serpent, corona). Shared draw state is `R.ctx` / `R.LW`.
- `src/geom/meshes.js`: mesh library + `mat()`. `src/data.js`: TIERS, FORMS, PIECE, WEAPONS, BOOSTS, MUTS, HZ, BOSS_NAMES. `src/audio/music.js`: Mus.
- `src/game.js`: state, update, input (listeners on the `#ui` overlay canvas), render. The world draws on the GPU (`gfx.V`); HUD, menus and text draw on the 2D overlay (`gfx.U`).
- `test/forms.html` (via `npm run dev`): every form on GPU vs canvas, side by side.

## Workflow
`npm install`, `npm run dev`, `npm run build` (→ docs/). Bump `VERSION` in `public/sw.js` on every release. Commit `docs/`.
Debug keys: Shift+N grow to goal (boss), Shift+K kill boss, Shift+G +mass, Shift+B cycle boosts. `window.__scalar.info()` / `.perf()` / `.renderer` / `.note()` for tests.
Headless check (Playwright Chromium with `--use-angle=swiftshader --enable-unsafe-swiftshader`): play all 14 levels by polling `__scalar.info()` (state `mutate` → Enter), expect tier progression 0..13 then loop 2 with no page errors. Swiftshader frame rate is meaningless; JS render time should stay around 4 ms.

## Open issues
1. **On Bob's iPhone the GPU path fails at start**: "shaderSource must be an instance of WebGLShader", i.e. createShader returned null because the context was lost at birth. The game now falls back to 2D and retries. Theory: Safari blocked WebGL for raw.githack.com after an earlier GPU reset. To test, compare `?debug` on raw.githack.com vs rawcdn.githack.com (full SHA) vs GitHub Pages. If the GPU fails on every host, look for an iOS-Metal issue in the GL code (MSAA depth renderbuffer, flat varyings, `discard` + depth).
2. GitHub Pages isn't enabled (Bob must do it in repo Settings → Pages: branch v2 or main, folder /docs or root).
3. Merge v2 → main once Bob approves, so the home-screen app updates (it works offline after one online launch).
4. Old Continue saves may resume one level off (the level list changed). On Quark, the red danger tint clashes with the tier colour.
5. Balance hasn't been tested on a device. Start speed was just lowered (340 → ~400 as you grow).

## Roadmap Bob agreed to
1. ✅ WebGL renderer + modules. 2. Playtesting & balance. 3. Style guide + real audio. 4. Content depth. 5. Native app shipping.
Recent asks: new quark hero (strings), polyp replacing the tadpole, boss camera framing the whole arena, slower start, weapon VFX overhaul.

## Commits
Author `robotjoshua <147077169+robotjoshua@users.noreply.github.com>`.
