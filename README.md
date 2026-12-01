![SCALAR](social.png)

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

## Making changes
Everything is in `index.html` (one file, no build step). After editing, bump `VERSION` in `sw.js` so installed copies pick up the update, then push. GitHub Pages redeploys in about a minute.
