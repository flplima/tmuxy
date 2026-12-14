/**
 * The status line: three areas, `status.left`, `status.center` and
 * `status.right`, drawn from the layout (docs/CUSTOMIZATION.md). The defaults
 * place the key hints left, the client's own temporary status ("Copied …")
 * in the centre, and the inbox counts, host and session right. tmux's own
 * status line is not rendered, and tmux's `display-message` output goes to
 * the snackbar. A layout with every area empty draws no line: the terminal
 * gets the row. Command mode takes over the whole line.
 */

import { useRef, useEffect, useCallback, useMemo, useState } from 'react';
import {
  useAppSelector,
  useAppSelectorShallow,
  useAppSend,
  useAppConfig,
} from '../machines/appHooks';
import {
  selectCommandMode,
  selectStatusMessage,
  selectSessionName,
  selectKeyBindings,
  selectPrefixActive,
  selectKeyTable,
  selectActivePaneCopyMode,
} from '../machines/selectors/ui';
import { selectGridDimensions } from '../machines/selectors/layout';
import { selectGridSlack } from '../machines/selectors/panesAndSidebars';
import { gridPixelSize } from '../domain/paneGeometry';
import { modeHints, normalHints } from './statusLineHints';
import { serverHostLabel } from '../domain/servers';
import { SessionMenu } from './SessionMenu';
import { useMenuEnv } from './menus/menuEnv';
import { StatusItem } from './statusLine/StatusItem';
import type { StatusScope } from './statusLine/StatusBuiltins';
import { useTextItems } from './statusLine/useTextItems';
import {
  isStatusLineShown,
  pickShown,
  shownStatusIds,
  statusAreaEntries,
  STATUS_AREAS,
  type StatusArea,
} from './statusLine/statusAreas';
import './TmuxStatusBar.css';

function CommandModeInput({
  prompt,
  input,
  gridWidth,
  overlay,
  send,
}: {
  prompt: string;
  input: string;
  gridWidth: number;
  /** No line is drawn: the prompt floats over the terminal's last row instead of taking one. */
  overlay: boolean;
  send: ReturnType<typeof useAppSend>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        send({ type: 'COMMAND_MODE_SUBMIT', value: inputRef.current?.value ?? '' });
      } else if (e.key === 'Escape') {
        e.preventDefault();
        send({ type: 'COMMAND_MODE_CANCEL' });
      }
    },
    [send],
  );

  return (
    <div
      className={`tmux-status-bar tmux-command-mode${overlay ? ' is-overlay' : ''}`}
      data-testid="tmux-command-mode"
    >
      <div className="tmux-command-input-wrapper" style={{ width: gridWidth }}>
        <span className="tmux-command-prompt">{prompt}</span>
        <input
          ref={inputRef}
          className="tmux-command-input"
          type="text"
          defaultValue={input}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          autoComplete="off"
        />
      </div>
    </div>
  );
}

const AREA_CLASS: Readonly<Record<StatusArea, string>> = {
  'status.left': 'tmux-statusline-left',
  'status.center': 'tmux-statusline-center',
  'status.right': 'tmux-statusline-right',
};

export function TmuxStatusBar({
  floatQueueRef,
}: {
  /** The slot the minimized floats' pills are drawn in (FloatQueue), at the line's right end. */
  floatQueueRef?: (el: HTMLDivElement | null) => void;
} = {}) {
  const commandMode = useAppSelector(selectCommandMode);
  const statusMessage = useAppSelector(selectStatusMessage);
  const { totalWidth, totalHeight, charWidth, charHeight } = useAppSelector(selectGridDimensions);
  const sessionName = useAppSelector(selectSessionName);
  const servers = useAppSelectorShallow((ctx) => ctx.servers);
  const currentServerId = useAppSelector((ctx) => ctx.currentServerId);
  const serverHostname = useAppSelector((ctx) => ctx.serverHostname);
  const keybindings = useAppSelector(selectKeyBindings);
  const prefixActive = useAppSelector(selectPrefixActive);
  const keyTable = useAppSelector(selectKeyTable);
  const inCopyMode = useAppSelector(selectActivePaneCopyMode);
  const layout = useAppSelector((ctx) => ctx.uiLayout);
  const env = useMenuEnv();
  const shown = useAppSelector((ctx) => shownStatusIds(ctx, env));
  const send = useAppSend();
  const { isDemo } = useAppConfig();
  const switcherRef = useRef<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const entries = useMemo(() => pickShown(statusAreaEntries(layout), shown), [layout, shown]);
  useTextItems(entries);

  const slack = useAppSelector(selectGridSlack);
  const gridPixelWidth = gridPixelSize(totalWidth, totalHeight, charWidth, charHeight, slack).width;
  const drawn = isStatusLineShown(layout);

  if (commandMode) {
    return (
      <CommandModeInput
        prompt={commandMode.prompt}
        input={commandMode.input}
        gridWidth={gridPixelWidth}
        overlay={!drawn}
        send={send}
      />
    );
  }
  if (!drawn) return null;

  const mode = keyTable ?? (prefixActive ? 'prefix' : inCopyMode ? 'copy' : null);
  const scope: StatusScope = {
    mode,
    hints: mode ? modeHints(keybindings, mode) : keybindings ? normalHints(keybindings) : null,
    statusMessage: statusMessage?.text ?? null,
    hostname: serverHostLabel(servers, currentServerId, isDemo, serverHostname),
    sessionName,
    // The switcher opens upward from the item's area, since the status line
    // is the window's last row.
    ...(isDemo
      ? {}
      : {
          onSwitcher: (item: HTMLElement) => {
            switcherRef.current = item.parentElement;
            if (!menuOpen) send({ type: 'SESSION_MENU_OPENED' });
            setMenuOpen(!menuOpen);
          },
        }),
  };

  return (
    <div className="tmux-status-bar" data-testid="tmux-status-bar">
      {/* Full width, whatever the pane grid measures: with a sidebar open the
          grid is narrower than the window, but the left area stays at the
          window's left edge and the right one at its right. */}
      <div className="tmux-statusline-inner">
        {STATUS_AREAS.map((area) => (
          <div
            key={area}
            className={AREA_CLASS[area]}
            hidden={area === 'status.right' && mode !== null}
          >
            {entries[area].map((entry) => (
              <StatusItem key={entry.id} area={area} entry={entry} scope={scope} />
            ))}
          </div>
        ))}
        <div className="tmux-statusline-floats" ref={floatQueueRef} />
      </div>
      {menuOpen && <SessionMenu anchorRef={switcherRef} onClose={() => setMenuOpen(false)} />}
    </div>
  );
}
