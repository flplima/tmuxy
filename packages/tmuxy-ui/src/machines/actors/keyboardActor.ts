/**
 * Keyboard Actor - Formats DOM keyboard events into tmux key syntax and
 * dispatches prefix, sticky key-table, root, and literal/keystroke ops.
 */

import { jumpDigit, jumpHintMode } from '../../domain/jumpHints';
import { clearNativeSelection, terminalSelection } from '../../infra/dom/nativeSelection';
import { fromCallback, type AnyActorRef, type EventObject } from 'xstate';
import type { KeyBindings } from '../../domain/wire';
import { getMobileInput, markKeyboardTarget } from '../../infra/dom/mobileKeyboard';
import { TmuxOp } from '../../domain/commands';
import { clientKeyFor, splitTableSwitch } from '../../domain/keyTables';
import type { CoreActionId } from '../../domain/actions/registry';
import { actionRun } from '../actionRuns';
import { activatesChromeButton, tabWalksChrome } from '../../infra/dom/chromeTab';
import {
  bindingKeyOf,
  formatTmuxKey,
  isModifierOnlyKey,
  isOptionAsMetaChord,
  isPaletteChord,
  isRealFormControl,
  isTextKey,
  withKeyName,
  windowShortcut,
} from './keyboard/keyFormatting';
import { handleModalOrCopyKeyDown } from './keyboard/modalAndCopyKeys';
import type { ContextView } from '../contextView';
import { overlayPaneId, ownerIsDrawn, type KeyContext } from '../selectors/keyboard';
import { setupImeClipboardAndFocusListeners } from './keyboard/imeAndClipboard';
import {
  createImageUpload,
  type PasteClipboardImage,
  type UploadImage,
} from './keyboard/imageUpload';
import { setupImageDropListeners } from './keyboard/imageDrop';
import { isReplayedPreviewKey, markReplayedPreviewKey } from '../../infra/dom/replayedKeys';
import { DEFAULT_PREFIX } from '../../domain/tmuxyConstants.gen';
import { copyPageSelection } from '../../infra/clipboard';
import { chordKey } from '../../domain/appShortcuts';
import { parseCommandToOp } from '../../domain/store/parseCommand';

const PREVIEW_SAFE_ROOT_COMMAND =
  /^(?:select-pane|selectp|select-window|selectw|previous-window|prev|next-window|next)(?:\s|$)/;

function isSafePreviewRootCommand(command: string): boolean {
  const trimmed = command.trim();
  if (trimmed.includes(';') || trimmed.includes('\n')) return false;
  // Read as an op, since tmux lists `tmuxy-nav-left` as the script it runs.
  return PREVIEW_SAFE_ROOT_COMMAND.test(trimmed) || parseCommandToOp(trimmed)._tag === 'Navigate';
}

/** The actor takes no events: what it needs from the machine it reads through `keys`. */
export interface KeyboardActorInput {
  parent: AnyActorRef;
  keys: ContextView<KeyContext>;
}

/** The binding tables, as the actor looks keys up in them. */
interface BindingMaps {
  prefixKey: string;
  /** How long a `bind -r` key keeps the prefix armed for the next repeat (tmux's `repeat-time`). */
  repeatTimeMs: number;
  prefix: Map<string, string>;
  prefixRepeat: Set<string>;
  root: Map<string, string>;
  tables: Map<string, Map<string, string>>;
}

const NO_BINDINGS: BindingMaps = {
  prefixKey: DEFAULT_PREFIX,
  repeatTimeMs: 500,
  prefix: new Map(),
  prefixRepeat: new Set(),
  root: new Map(),
  tables: new Map(),
};

function bindingMaps(kb: KeyBindings): BindingMaps {
  return {
    prefixKey: kb.prefix_key,
    repeatTimeMs: kb.repeat_time_ms,
    prefix: new Map(kb.prefix_bindings.map((b) => [b.key, b.command])),
    prefixRepeat: new Set(kb.prefix_bindings.filter((b) => b.repeat).map((b) => b.key)),
    root: new Map(kb.root_bindings.map((b) => [b.key, b.command])),
    tables: new Map(
      Object.entries(kb.tables).map(([name, bindings]) => [
        name,
        new Map(bindings.map((b) => [b.key, b.command])),
      ]),
    ),
  };
}

/** Where the page shows the keyboard is: `data-keyboard-target` on the hidden input. */
function keyboardMark(keys: KeyContext): string {
  if (ownerIsDrawn(keys.owner)) return `${keys.owner.kind}-sidebar`;
  return overlayPaneId(keys.owner) ?? keys.activePaneId ?? '';
}

const PREFIX_TIMEOUT_MS = 8000;

export function createKeyboardActor(
  uploadImage?: UploadImage,
  pasteClipboardImage?: PasteClipboardImage,
) {
  return fromCallback<EventObject, KeyboardActorInput>(({ input }) => {
    const { keys } = input;
    let bindingsSource: KeyBindings | null = null;
    let bindings = NO_BINDINGS;
    const currentBindings = (kb: KeyBindings | null): BindingMaps => {
      if (kb !== bindingsSource) {
        bindingsSource = kb;
        bindings = kb ? bindingMaps(kb) : NO_BINDINGS;
      }
      return bindings;
    };

    const imageUpload = uploadImage
      ? createImageUpload({ parent: input.parent, keys, uploadImage, pasteClipboardImage })
      : undefined;
    const cleanupImageDrop = imageUpload && setupImageDropListeners(keys, imageUpload);
    const imeClipboard = setupImeClipboardAndFocusListeners({
      parent: input.parent,
      keys,
      imageUpload,
    });

    let prefixActive = false;
    let prefixRepeatOnly: ReadonlySet<string> | null = null;
    let prefixTimer: ReturnType<typeof setTimeout> | null = null;
    const clearPrefixTimer = () => {
      if (prefixTimer) {
        clearTimeout(prefixTimer);
        prefixTimer = null;
      }
    };
    const prefixMode = {
      get active() {
        return prefixActive;
      },
      get repeatOnly() {
        return prefixRepeatOnly;
      },
      enter(timeoutMs = PREFIX_TIMEOUT_MS, repeatOnly: ReadonlySet<string> | null = null) {
        prefixActive = true;
        prefixRepeatOnly = repeatOnly;
        input.parent.send({
          type: 'PREFIX_MODE_CHANGE',
          active: true,
          repeatOnly: repeatOnly ? [...repeatOnly] : null,
        });
        clearPrefixTimer();
        prefixTimer = setTimeout(() => {
          prefixActive = false;
          prefixRepeatOnly = null;
          prefixTimer = null;
          input.parent.send({ type: 'PREFIX_MODE_CHANGE', active: false });
        }, timeoutMs);
      },
      exit(notify = true) {
        const wasActive = prefixActive;
        prefixActive = false;
        prefixRepeatOnly = null;
        clearPrefixTimer();
        if (notify && wasActive) {
          input.parent.send({ type: 'PREFIX_MODE_CHANGE', active: false });
        }
      },
    };

    let keyTable: string | null = null;
    const setKeyTable = (table: string | null) => {
      if (table === keyTable) return;
      keyTable = table;
      input.parent.send({ type: 'KEY_TABLE_CHANGE', table });
    };

    // The keys the client answers itself run registry actions, every one an
    // app machine event (a test beside the registry holds that).
    const runClientKey = (action: CoreActionId) => {
      const run = actionRun(action);
      if (run.kind === 'event') input.parent.send(run.event);
    };

    const notifyKeyPress = (event: KeyboardEvent) =>
      input.parent.send({ type: 'KEY_PRESS', key: event.key });

    // A selection over terminal text is already on the clipboard (copied on
    // the release that made it). The next key — Ctrl+C, Cmd+C, a letter —
    // clears the highlight and is processed as typed: Ctrl+C interrupts the
    // shell, a letter goes to the pane, Cmd+C copies the same text again
    // before the highlight goes. A modifier on its own leaves it, so Shift
    // or Cmd pressed on the way to a chord does not lose it.
    const handleKeyDown = (rawEvent: KeyboardEvent) => {
      const event = withKeyName(rawEvent);
      // The replay mark is on the raw event; a renamed key is a new object.
      if (isReplayedPreviewKey(rawEvent)) markReplayedPreviewKey(event);
      const ctx = keys.get();
      if (!ctx.enabled) return;
      if (isRealFormControl(event.target)) return;
      const selected =
        (!isModifierOnlyKey(event.key) || isOptionAsMetaChord(event, ctx.optionAsMeta)) &&
        terminalSelection() !== null;
      try {
        routeKeyDown(event, ctx);
      } finally {
        if (selected) {
          clearNativeSelection();
          imeClipboard.noteSelectionCleared();
        }
      }
    };

    const routeKeyDown = (event: KeyboardEvent, ctx: KeyContext) => {
      if (
        event.key === 'Tab' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        tabWalksChrome(event.target)
      ) {
        return;
      }
      if (activatesChromeButton(event)) return;

      const optionAsMetaChord = isOptionAsMetaChord(event, ctx.optionAsMeta);

      if (imeClipboard.isComposing() || event.isComposing) return;
      if (event.keyCode === 229 && !isTextKey(event, ctx.optionAsMeta) && !optionAsMetaChord)
        return;

      if (isModifierOnlyKey(event.key) && !optionAsMetaChord) return;
      // Paste keys are the browser's: its paste event types the clipboard.
      if ((event.ctrlKey || event.metaKey) && chordKey(event) === 'v') return;
      if (windowShortcut(event) && event.code === 'KeyV') return;

      const replayed = isReplayedPreviewKey(event);

      // The command palette, from anywhere: over a scroll view, a question, a
      // sticky table. Only from the user's own keyboard, never a page's replay.
      if (!replayed && isPaletteChord(event)) {
        event.preventDefault();
        prefixMode.exit();
        setKeyTable(null);
        runClientKey('core.palette.open');
        return;
      }
      // While it is open the keys are its field's (a real form control, which
      // never gets here). A key that arrives anyway found the focus elsewhere:
      // Escape still closes the palette, and nothing is typed into a pane
      // the palette is drawn over.
      if (ctx.paletteOpen) {
        event.preventDefault();
        if (event.key === 'Escape') input.parent.send({ type: 'CLOSE_PALETTE' });
        return;
      }

      if (
        handleModalOrCopyKeyDown(event, input.parent, {
          keys: ctx,
          prefixActive: prefixMode.active,
          copySelection: imeClipboard.copySelection,
          rootBound: (key) => currentBindings(ctx.keybindings).root.has(key),
        })
      ) {
        return;
      }

      // Ctrl+Shift+C copies the page's selection, as in a terminal emulator.
      // After the copy keys above, which copy a client selection (select-all,
      // the scroll view) with the same key.
      if (!replayed && windowShortcut(event) && !event.metaKey && event.code === 'KeyC') {
        event.preventDefault();
        copyPageSelection();
        return;
      }

      // A replayed chord from an HtmlPreview frame already moved focus back to
      // the pane on the first key, so a second replayed chord while prefix or
      // a sticky key table is armed can only come from the frame reclaiming
      // focus to chain a multi-chord shortcut. Cancel the armed state and drop it.
      if (replayed && (prefixMode.active || keyTable !== null)) {
        prefixMode.exit();
        setKeyTable(null);
        return;
      }

      const runBinding = (binding: string): string | null | undefined => {
        const { command, table } = splitTableSwitch(binding);
        if (command) {
          input.parent.send({ type: 'SEND_TMUX_COMMAND', command: `${ctx.bindingPin}${command}` });
        }
        return table;
      };

      const hiddenInputText =
        event.target === getMobileInput() && isTextKey(event, ctx.optionAsMeta);
      if (!hiddenInputText) event.preventDefault();

      if (
        event.key === 'Escape' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        ctx.owner.kind === 'float' &&
        keyTable === null &&
        !prefixMode.active &&
        !ctx.focusPaneTakesEscape
      ) {
        input.parent.send({ type: 'CLOSE_FLOAT', paneId: ctx.owner.paneId });
        return;
      }

      const { prefixKey, repeatTimeMs, prefix, prefixRepeat, root, tables } = currentBindings(
        ctx.keybindings,
      );

      const formattedKey = formatTmuxKey(event, ctx.optionAsMeta);

      if (prefixMode.active && prefixMode.repeatOnly) {
        if (!prefixMode.repeatOnly.has(bindingKeyOf(event))) prefixMode.exit();
      }

      if (formattedKey === prefixKey && !event.repeat) {
        event.preventDefault();
        setKeyTable(null);
        if (prefixMode.active) {
          prefixMode.exit();
          input.parent.send({
            type: 'DISPATCH_OP',
            op: TmuxOp.SendKeys({ target: ctx.target, keys: prefixKey }),
          });
        } else {
          prefixMode.enter();
        }
        notifyKeyPress(event);
        return;
      }

      if (prefixMode.active) {
        event.preventDefault();
        const bindingKey = bindingKeyOf(event);

        const clientKey = clientKeyFor('prefix', bindingKey, prefix.has(bindingKey));
        if (clientKey) {
          runClientKey(clientKey);
          prefixMode.exit();
          notifyKeyPress(event);
          return;
        }

        // `prefix M-y` and `prefix C-o` are bindings of their own (a plugin's
        // `[[keys]]` among them): with Ctrl or Alt held the key is looked up
        // with them first, then bare as it always was.
        const modified = event.ctrlKey || event.altKey ? prefix.get(formattedKey) : undefined;
        const bindingCommand = modified ?? prefix.get(bindingKey);
        if (bindingCommand) {
          const table = runBinding(bindingCommand);
          if (table) {
            prefixMode.exit();
            setKeyTable(table);
          } else if (prefixRepeat.has(bindingKey)) {
            prefixMode.enter(repeatTimeMs, prefixRepeat);
          } else {
            prefixMode.exit();
          }
          notifyKeyPress(event);
          return;
        }

        prefixMode.exit();
        notifyKeyPress(event);
        return;
      }

      if (keyTable !== null) {
        event.preventDefault();
        const bindingKey = bindingKeyOf(event);
        const clientKey = clientKeyFor(
          keyTable,
          bindingKey,
          tables.get(keyTable)?.has(bindingKey) ?? false,
        );
        if (event.key === 'Escape') {
          setKeyTable(null);
        } else if (clientKey) {
          runClientKey(clientKey);
          setKeyTable(null);
        } else {
          const binding = tables.get(keyTable)?.get(bindingKey);
          setKeyTable(binding ? (runBinding(binding) ?? null) : null);
        }
        notifyKeyPress(event);
        return;
      }

      // ctrl+alt+1…9: the Nth pane of the tab in front, as the hints number them.
      const paneDigit = jumpHintMode(event) === 'panes' ? jumpDigit(event.code) : null;
      if (!replayed && paneDigit) {
        event.preventDefault();
        input.parent.send({ type: 'SELECT_PANE_BY_POSITION', position: paneDigit });
        notifyKeyPress(event);
        return;
      }

      // ctrl+1…9: the Nth tab of the strip, ctrl+0 the overview. The digit
      // row is read off the key, as the pane jump's is (AZERTY types `&` on
      // the 1 without Shift); a digit typed there with Shift, or on the
      // numpad, as typed.
      const placedDigit =
        jumpHintMode(event) === 'tabs' ? /^Digit([0-9])$/.exec(event.code)?.[1] : undefined;
      const tabDigit = placedDigit ?? (/^[0-9]$/.test(event.key) ? event.key : undefined);
      if (!replayed && event.ctrlKey && !event.altKey && !event.metaKey && tabDigit) {
        if (tabDigit === '0') {
          runClientKey('core.overview.toggle');
        } else {
          input.parent.send({ type: 'SELECT_TAB_BY_POSITION', position: Number(tabDigit) });
        }
        notifyKeyPress(event);
        return;
      }

      const rootCommand = formattedKey ? root.get(formattedKey) : undefined;
      if (rootCommand) {
        if (replayed && !isSafePreviewRootCommand(rootCommand)) return;
        event.preventDefault();
        const table = runBinding(rootCommand);
        if (table && !replayed) setKeyTable(table);
        notifyKeyPress(event);
        return;
      }

      if (replayed) return;
      if (ownerIsDrawn(ctx.owner)) return;
      if (hiddenInputText) return;

      const { target } = ctx;
      let op: TmuxOp;
      if (isTextKey(event, ctx.optionAsMeta)) {
        op = TmuxOp.SendText({ target, text: event.key });
      } else if (formattedKey) {
        op = TmuxOp.SendKeys({ target, keys: formattedKey });
      } else {
        return;
      }
      input.parent.send({ type: 'DISPATCH_OP', op });
      notifyKeyPress(event);
    };

    window.addEventListener('keydown', handleKeyDown);

    const unsubscribe = keys.subscribe((ctx) => {
      imeClipboard.syncKeyboardInputTarget();
      markKeyboardTarget(keyboardMark(ctx));
    });

    return () => {
      unsubscribe();
      imeClipboard.cleanup();
      cleanupImageDrop?.();
      imageUpload?.abort();
      prefixMode.exit(false);
      window.removeEventListener('keydown', handleKeyDown);
    };
  });
}
