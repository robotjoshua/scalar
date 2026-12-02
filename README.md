![SCALAR](public/social.png)

# SCALAR

**Eat what is smaller. Outgrow what hunts you.** A vector-glow arcade climb through 14 scales: quark, nucleus, atom, protein, cell, xenobot, swarm, organism, lattice, serpent, vortex, planet, star, galaxy. Then the black hole warps you back to the quark, and everything is hungrier.

### ▶ Play: https://robotjoshua.github.io/scalar/

## Put it on your home screen
- **iPhone (Safari):** Share → *Add to Home Screen*
- **Android (Chrome):** ⋮ → *Install app*

It launches full-screen from its icon and plays offline after the first load.

## How it plays
| | |
|---|---|
| **Left stick** | move |
| **Right stick** | aim & fire (each level has its own weapon; shots cost a little mass) |
| **Middle** | fire a stored boost (Bloom, Magnet, Blaster, Mines, Nova). Empty = dash |
| **Smaller things** | food |
| **Bigger things** | hunt you, until you outgrow them |
| **Top line** | fill it to grow into the next scale |

Keyboard: WASD move · mouse aims & fires · Space boost/dash · Esc pause.

Controller (Xbox, PlayStation, Switch Pro, MFi; works on iPhone too): left stick or D-pad move · right stick aim & fire · RT/RB fire ahead · A/X/LB/LT boost or dash · Start pause · menus with D-pad, A, B. Press any button once so the browser sees it.

## Project layout (v2)
| | |
|---|---|
| `src/engine/gl.js` | WebGL2 renderer: batched lines and gradient fills, 4× MSAA, shader bloom, vignette. Falls back to canvas 2D if WebGL2 is missing (or add `?canvas2d` to the URL) |
| `src/render/forms.js` | how every creature and object is drawn |
| `src/geom/meshes.js` | the wireframe mesh library |
| `src/data.js` | the 14 scales, forms, pieces, weapons, boosts, hazards, mutations |
| `src/audio/music.js` | generative music and sound effects |
| `src/game.js` | rules, input, menus, the frame loop |
| `test/forms.html` | every form drawn by the GPU renderer and by canvas 2D side by side |

## Making changes
```
npm install
npm run dev      # live reload at http://localhost:5173
npm run build    # writes the playable single file to docs/
```
Bump `VERSION` in `public/sw.js` so installed copies pick up the update, then commit `docs/` and push. GitHub Pages serves the `main` branch, folder `/docs`.
