/**
 * KeyRow — the keys a phone keyboard has no key for, in even rows of six
 * under the terminal, so each key is as wide as the screen allows. The keys
 * are the area `phone.keys` (`domain/ui/phoneAreas.ts`, `rowKeys.ts`): by
 * default esc, tab, ctrl, alt, the prefix, ⌨, the arrows, enter and the mic,
 * each a `core.phone.key.*` item; an action the layout adds runs as a bar's
 * button does. An empty area draws no row.
 *
 * Each key is pressed through the keyboard path (`infra/dom/keyLatch` → a keydown
 * on the window), so the prefix, the bindings and copy mode treat it as a typed
 * key. ctrl and alt latch for the next key, from this row or the phone's own
 * keyboard; a second tap locks them. The prefix key presses the prefix the
 * bindings name as one chord; a second tap while armed cancels it, as Escape does.
 * The mic listens until the speaker pauses and types what it heard into the
 * pane as the phone keyboard would (`infra/dictation`); it is lit while it
 * listens, and a second tap stops it.
 *
 * Held, ⌨ opens the compose sheet instead (ComposeSheet.tsx, useComposeHold.ts):
 * the whole screen to write in with the phone keyboard's autocorrect and
 * suggestions, pasted into the active pane at once.
 *
 * A key never takes focus: the hidden input keeps it, so the phone keyboard
 * stays up while the row is used. WebKit moves the focus on a touch whatever
 * pointerdown and mousedown prevent, so a touch is stopped at `touchstart`
 * too (which also drops the click after it: a touch presses on pointerup) and
 * the focus is put back after every press.
 */

import {
  memo,
  useEffect,
  type CSSProperties,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
} from 'react';
import {
  getLatches,
  pressChord,
  pressKey,
  subscribeLatches,
  tapModifier,
} from '../../infra/dom/keyLatch';
import { createKeyRepeat } from './keyRepeat';
import { ComposeSheet } from './ComposeSheet';
import { useComposeHold } from './useComposeHold';
import { holdMobileKeyboard, toggleMobileKeyboard, typeText } from '../../infra/dom/mobileKeyboard';
import { createDictation } from '../../infra/dictation';
import { useAppSelector, useAppSend } from '../../machines/appHooks';
import { selectKeyBindings, selectPrefixActive } from '../../machines/selectors/ui';
import { selectPaneById } from '../../machines/selectors/panesAndSidebars';
import { runRequestEvents } from '../../machines/app/actions/runRequest';
import { TmuxOp } from '../../domain/commands';
import { phoneKeys } from '../../domain/ui/phoneAreas';
import { MenuIcon } from '../menus/MenuIcons';
import { rowKeyName, rowKeys, type RowKey } from './rowKeys';
import { keyEventInitOf } from '../../machines/actors/keyboard/keyFormatting';
import './KeyRow.css';
import { DEFAULT_PREFIX } from '../../domain/tmuxyConstants.gen';

const AREA = 'phone.keys';

/** A microphone: a capsule on a stand. */
function Mic() {
  return (
    <svg
      className="key-row-icon"
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <rect x="6.25" y="1.75" width="5.5" height="9" rx="2.75" />
      <path d="M3.5 8.5a5.5 5.5 0 0 0 11 0" />
      <line x1="9" y1="14" x2="9" y2="16.25" />
    </svg>
  );
}

function arrowAt(x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y)?.closest('[data-arrow]');
  return el?.getAttribute('data-arrow') ?? null;
}

export const KeyRow = memo(function KeyRow() {
  const rowRef = useRef<HTMLDivElement>(null);
  // A touch presses on pointerup; the click it may still raise is that press's.
  const touched = useRef(false);
  const restoreFocus = useRef<() => void>(() => {});
  const latches = useSyncExternalStore(subscribeLatches, getLatches);
  const send = useAppSend();
  const activePaneId = useAppSelector((ctx) => ctx.activePaneId);
  const [listening, setListening] = useState(false);
  const dictation = useMemo(
    () =>
      createDictation({
        onText: typeText,
        onListening: setListening,
        onError: (text) => send({ type: 'NOTIFY', kind: 'error', text }),
      }),
    [send],
  );
  useEffect(() => () => dictation.dispose(), [dictation]);
  const prefixActive = useAppSelector(selectPrefixActive);
  const prefixKey = useAppSelector(selectKeyBindings)?.prefix_key ?? DEFAULT_PREFIX;
  const repeat = useMemo(() => createKeyRepeat(pressKey), []);
  const layout = useAppSelector((ctx) => ctx.uiLayout);
  const keys = useMemo(() => rowKeys(phoneKeys(layout)), [layout]);
  const activePane = useAppSelector((ctx) =>
    activePaneId ? selectPaneById(ctx, activePaneId) : undefined,
  );

  const compose = useComposeHold();
  const sendComposed = (text: string) => {
    if (!activePaneId) return;
    send({ type: 'DISPATCH_OP', op: TmuxOp.PasteText({ target: activePaneId, text }) });
  };

  const press = (k: RowKey) => {
    const p = k.press;
    if (!p) {
      for (const event of runRequestEvents({ action: k.action, paneId: null, args: k.args })) {
        send(event);
      }
      return;
    }
    switch (p.kind) {
      case 'modifier':
        return tapModifier(p.modifier);
      case 'prefix': {
        if (prefixActive) return pressKey('Escape');
        const chord = keyEventInitOf(prefixKey);
        return chord ? pressChord(chord) : undefined;
      }
      case 'keyboard':
        if (compose.wasHeld()) return;
        return toggleMobileKeyboard(activePaneId);
      case 'mic':
        return dictation.toggle();
      case 'key':
        return pressKey(p.key);
    }
  };

  const empty = keys.length === 0;
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const stop = (e: TouchEvent) => {
      if (e.cancelable && (e.target as Element).closest('button')) e.preventDefault();
    };
    row.addEventListener('touchstart', stop, { passive: false });
    return () => row.removeEventListener('touchstart', stop);
  }, [empty]);

  const tap = (k: RowKey) => {
    press(k);
    if (k.press?.kind === 'keyboard') return;
    restoreFocus.current();
    requestAnimationFrame(restoreFocus.current);
  };

  // The arrows press on touch, not on the click after it: the repeat and the
  // slide both start the moment the finger lands.
  const arrowDown = (k: RowKey, e: PointerEvent<HTMLButtonElement>) => {
    if (!k.arrow || k.press?.kind !== 'key') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    repeat.start(k.press.key);
  };
  const arrowMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (repeat.current === null && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    repeat.slide(arrowAt(e.clientX, e.clientY));
  };
  const arrowUp = () => repeat.stop();
  // The finger off a key: no longer pressed, and an arrow's repeat or ⌨'s hold ends.
  const release = (k: RowKey, e: PointerEvent<HTMLButtonElement>) => {
    delete e.currentTarget.dataset.down;
    if (k.press?.kind === 'keyboard') compose.up();
    else if (k.arrow) {
      arrowUp();
      restoreFocus.current();
    }
  };
  const releaseUp = (k: RowKey, e: PointerEvent<HTMLButtonElement>) => {
    const over = e.currentTarget.contains(document.elementFromPoint(e.clientX, e.clientY));
    release(k, e);
    if (touched.current && over && !k.arrow) tap(k);
  };

  if (empty) return null;
  return (
    <div
      ref={rowRef}
      className="key-row"
      role="toolbar"
      aria-label="Keys"
      style={{ '--key-row-count': keys.length } as CSSProperties}
    >
      {compose.composing && (
        <ComposeSheet
          title={
            activePane
              ? `Send to pane ${activePane.tmuxId} - ${activePane.command}`
              : 'Send to the pane'
          }
          inputRef={compose.inputRef}
          onSend={sendComposed}
          onClose={compose.close}
        />
      )}
      {keys.map((k) => {
        const p = k.press;
        const pressed =
          p?.kind === 'modifier'
            ? latches[p.modifier] !== 'off'
            : p?.kind === 'mic'
              ? listening
              : p?.kind === 'prefix'
                ? prefixActive
                : null;
        const locked = p?.kind === 'modifier' && latches[p.modifier] === 'locked';
        const arrow = k.arrow;
        const keyboard = p?.kind === 'keyboard';
        return (
          <button
            key={k.id}
            type="button"
            className={`key-row-key${pressed ? ' is-latched' : ''}${locked ? ' is-locked' : ''}`}
            aria-label={rowKeyName(k, prefixKey)}
            aria-pressed={pressed ?? undefined}
            data-key-row={k.label}
            data-item={k.id}
            data-area={AREA}
            data-arrow={arrow && p?.kind === 'key' ? p.key : undefined}
            tabIndex={-1}
            onPointerDown={(e) => {
              e.preventDefault();
              touched.current = e.pointerType === 'touch';
              restoreFocus.current = holdMobileKeyboard();
              e.currentTarget.dataset.down = '';
              if (keyboard) compose.down(e);
              arrowDown(k, e);
            }}
            onPointerMove={arrow ? arrowMove : undefined}
            onPointerUp={(e) => releaseUp(k, e)}
            onPointerCancel={(e) => release(k, e)}
            onPointerLeave={(e) => delete e.currentTarget.dataset.down}
            onContextMenu={keyboard ? (e) => e.preventDefault() : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={
              arrow
                ? undefined
                : () => {
                    if (touched.current) touched.current = false;
                    else tap(k);
                  }
            }
          >
            {k.icon ? <MenuIcon name={k.icon} /> : p?.kind === 'mic' ? <Mic /> : k.label}
          </button>
        );
      })}
    </div>
  );
});
