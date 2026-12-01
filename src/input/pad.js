// Game controllers (Xbox, PlayStation, Switch Pro, MFi) through the Gamepad API.
// Works in Safari on iPhone/iPad/Mac and in Chrome/Edge/Firefox. Browsers hide a controller
// until one of its buttons is pressed, so "connected" only shows up after the first press.
//
// Standard mapping:   0 A/✕  1 B/○  2 X/□  3 Y/△  4 LB/L1  5 RB/R1  6 LT/L2  7 RT/R2
//                     8 View/Share  9 Menu/Options  10 L3  11 R3  12-15 D-pad up/down/left/right
export const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

const DEAD = .18;   // stick deadzone (radial: no snapping to the axes)

// radial deadzone, then rescale so the usable range still runs 0..1
function stick(x, y) {
  const m = Math.hypot(x, y);
  if (m < DEAD) return [0, 0, 0];
  const r = Math.min(1, (m - DEAD) / (1 - DEAD));
  return [x / m * r, y / m * r, r];
}

export function createPad() {
  const pad = {
    connected: false, active: false, name: '',
    mx: 0, my: 0, mm: 0,      // left stick (or D-pad): move
    ax: 0, ay: 0, am: 0,      // right stick: aim
    trigger: false,           // RT / RB held: fire straight ahead
    down: new Array(17).fill(false), prev: new Array(17).fill(false),
    pressed(b) { return this.down[b] && !this.prev[b]; },
    poll, rumble,
  };
  let gp = null;

  addEventListener('gamepadconnected', e => { pad.connected = true; pad.name = e.gamepad.id; });
  addEventListener('gamepaddisconnected', () => { pad.connected = false; pad.active = false; gp = null; });

  // read the newest state once per frame
  function poll() {
    pad.prev = pad.down.slice();
    gp = null;
    let list = [];
    try { list = navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) {}
    // use the controller that was touched most recently
    for (const g of list) if (g && g.connected && (!gp || g.timestamp > gp.timestamp)) gp = g;
    if (!gp) { pad.down.fill(false); pad.mx = pad.my = pad.mm = pad.ax = pad.ay = pad.am = 0; pad.trigger = false; pad.connected = false; return pad; }
    pad.connected = true; pad.name = gp.id;
    const b = gp.buttons, ax = gp.axes;
    for (let i = 0; i < pad.down.length; i++) pad.down[i] = !!(b[i] && (b[i].pressed || b[i].value > .5));
    let [mx, my, mm] = stick(ax[0] || 0, ax[1] || 0);
    const dx = (pad.down[BTN.RIGHT] ? 1 : 0) - (pad.down[BTN.LEFT] ? 1 : 0), dy = (pad.down[BTN.DOWN] ? 1 : 0) - (pad.down[BTN.UP] ? 1 : 0);
    if (!mm && (dx || dy)) { const d = Math.hypot(dx, dy); mx = dx / d; my = dy / d; mm = 1; }
    pad.mx = mx; pad.my = my; pad.mm = mm;
    [pad.ax, pad.ay, pad.am] = stick(ax[2] || 0, ax[3] || 0);
    pad.trigger = pad.down[BTN.RT] || pad.down[BTN.RB] || (b[7] && b[7].value > .3);
    // the controller is "active" (on-screen sticks hide) while it is in use;
    // touching the screen hands control back to touch (see touched())
    if (mm || pad.am || pad.down.some(Boolean)) pad.active = true;
    return pad;
  }
  pad.touched = () => { pad.active = false; };

  // strong: 0..1 low rumble, weak: 0..1 high buzz. Chrome/Edge support it; Safari ignores it.
  function rumble(strong, weak, ms) {
    const a = gp && gp.vibrationActuator;
    if (!a) return;
    try {
      if (a.playEffect) a.playEffect(a.effects && !a.effects.includes('dual-rumble') ? a.effects[0] : 'dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
      else if (a.pulse) a.pulse(Math.max(strong, weak), ms);
    } catch (e) {}
  }
  return pad;
}
