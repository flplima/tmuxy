/**
 * Link Modifier Actor - tracks whether the platform's "open link" modifier is
 * held (Cmd on macOS, Ctrl elsewhere) and reflects it as a class on <body>.
 *
 * Auto-detected URLs are just text that happens to look like a link, so they
 * stay inert until the user asks for them: the class arms pointer interaction
 * on `.terminal-autolink` so only the hovered link instance underlines and
 * becomes clickable (see `.terminal-autolink` in styles/terminal.css).
 * OSC 8 hyperlinks are declared by the application itself and never depend on
 * this — they are always live.
 *
 * A body class rather than machine context: the affordance flips for every
 * pane at once, and threading it through React would re-render the whole
 * terminal tree on each press.
 */

import { fromCallback } from 'xstate';
import { isMacPlatform } from '../../infra/platform';
import { clearHotAutolinks, highlightAutolinkAtPoint } from '../../infra/dom/linkHover';
import { TERMINAL_AUTOLINK } from '../../infra/dom/terminalDom';

export const LINK_MODIFIER_CLASS = 'link-modifier-held';

export type LinkModifierActorEvent = { type: 'NOOP' };

export function createLinkModifierActor() {
  return fromCallback<LinkModifierActorEvent>(() => {
    // Cmd opens a link on Apple, Ctrl elsewhere — the convention every editor
    // and browser uses.
    const apple = isMacPlatform();
    let held = false;
    let pointer: { x: number; y: number } | null = null;
    const autolinkSelector = `a.${TERMINAL_AUTOLINK}[href]`;

    const set = (next: boolean) => {
      if (next === held) return;
      held = next;
      document.body.classList.toggle(LINK_MODIFIER_CLASS, next);
      if (next) {
        // When the modifier is pressed while the pointer already rests on an
        // autolink (which had `pointer-events: none`), mouseover may not fire
        // until the pointer moves; sync hover state immediately so all wrapped
        // fragments of that link instance light up together.
        if (pointer) highlightAutolinkAtPoint(pointer.x, pointer.y);
      } else {
        // Releasing the modifier restores `pointer-events: none` on autolinks,
        // so moving away afterward won't fire mouseout on them; clear any hot
        // autolink now so it cannot stay highlighted on the next press.
        clearHotAutolinks();
      }
    };

    // Reading the modifier off every key and pointer event (rather than
    // tracking `key === 'Meta'` presses) also recovers the right state for a
    // key released outside the window, and for the modifier being down before
    // the first keydown.
    const onKey = (e: KeyboardEvent) => set(apple ? e.metaKey : e.ctrlKey);
    const onMouseMove = (e: MouseEvent) => {
      pointer = { x: e.clientX, y: e.clientY };
      set(apple ? e.metaKey : e.ctrlKey);
      if (held && !(e.target instanceof Element && e.target.closest(autolinkSelector))) {
        clearHotAutolinks();
      }
    };
    const onMouseLeave = () => {
      pointer = null;
      if (held) clearHotAutolinks();
    };
    const clear = () => {
      pointer = null;
      set(false);
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', onMouseLeave);
    // Cmd+Tab and Cmd+` switch apps while the modifier is still down, so the
    // keyup never arrives and the modifier class would stay stuck on.
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', clear);

    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('mousemove', onMouseMove);
      document.documentElement.removeEventListener('mouseleave', onMouseLeave);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', clear);
      clear();
    };
  });
}
