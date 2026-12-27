/**
 * Mouse and keyboard input on the suite's display, sent with `xdotool` the way
 * a person's hand does: through the X server, to whatever is under the pointer
 * or has the focus. WebDriver's own clicks and keys do not do that: switching
 * into a frame makes it the focused frame without clearing the top document's
 * focused element, so only real input shows what a user's click does.
 */

const { execFileSync } = require('child_process');

function xdotool(...args) {
  execFileSync('xdotool', args, {
    env: { ...process.env, DISPLAY: process.env.DISPLAY || ':99' },
    stdio: 'ignore',
    timeout: 5000,
  });
}

/**
 * Click the middle of the element matching `selector` in the app's own
 * document. The display has no window manager, so the window sits at its
 * `screenX`/`screenY` with no frame around it.
 */
async function clickElement(driver, selector) {
  const at = await driver.execute((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return {
      x: Math.round(screenX + r.left + r.width / 2),
      y: Math.round(screenY + r.top + r.height / 2),
    };
  }, selector);
  xdotool('mousemove', String(at.x), String(at.y));
  xdotool('click', '1');
}

/** Press a chord such as `ctrl+c`, as xdotool names it. */
function pressChord(chord) {
  xdotool('key', chord);
}

module.exports = { clickElement, pressChord };
