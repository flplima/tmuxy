/**
 * What each `core.status.*` item draws: the key hints, the client's own
 * status message, the inbox counts, the host and the session. Each one puts
 * the item's attributes (`data-item`, `data-area`) on its own root, so a
 * theme reaches it as it reaches any item.
 */

import { useEffect } from 'react';
import { useAppSelector, useAppSend, useAppConfig } from '../../machines/appHooks';
import { HINT_SEPARATOR, type Hint } from '../statusLineHints';
import {
  activityCounts,
  activityCountsLabel,
  countedPane,
  FAILED,
  WAITING,
} from '../../domain/activity';
import { PANE_STATE_GLYPH, type PaneStateName } from '../../domain/paneState';
import type { ItemAttrs } from '../bars/BarItem';

/** What the line knows that the built-ins draw from. */
export interface StatusScope {
  /** The key table or mode the hints describe; null in normal mode. */
  readonly mode: string | null;
  readonly hints: readonly Hint[] | null;
  readonly statusMessage: string | null;
  readonly hostname: string;
  readonly sessionName: string;
  /** Open the session switcher under the area that holds `item`; absent in the demo. */
  readonly onSwitcher?: (item: HTMLElement) => void;
}

export interface BuiltinProps {
  attrs: ItemAttrs;
  scope: StatusScope;
}

function Separator() {
  return <span className="statusline-separator">{HINT_SEPARATOR}</span>;
}

/** See statusLineHints.ts for what each mode says and the 80-column rule. */
export function HintLine({ attrs, scope: { hints, mode } }: BuiltinProps) {
  if (!hints) return null;
  return (
    <span
      className="statusline-hints"
      data-testid="statusline-hints"
      data-key-mode={mode ?? 'normal'}
      {...attrs}
    >
      {mode && <span className="statusline-mode">{mode.toUpperCase()}</span>}
      {hints.map((hint, i) => (
        <span key={hint.key}>
          {(mode || i > 0) && <Separator />}
          <span className="statusline-bracket">[</span>
          <kbd>{hint.key}</kbd>
          <span className="statusline-bracket">]</span>{' '}
          <span className="statusline-hint-desc">{hint.label}</span>
        </span>
      ))}
    </span>
  );
}

export function StatusMessage({ attrs, scope }: BuiltinProps) {
  if (!scope.statusMessage) return null;
  return (
    <pre className="tmux-status-bar-content tmux-status-message" {...attrs}>
      {scope.statusMessage}
    </pre>
  );
}

/**
 * How often the status line's counts read the panes of every session. A state
 * that moves in the session in view is read at once, by the model update.
 */
const COUNTS_REFRESH_MS = 5000;

/**
 * One count: the icon a pane's own mark draws for the state (the terminal
 * font's warning triangle or circled x), then the number. Both take the line's
 * colour, which the tmux status style sets, so the icon reads on any of them.
 */
function InboxCount({
  state,
  count,
  testId,
}: {
  state: PaneStateName;
  count: number;
  testId: string;
}) {
  return (
    <span className="statusline-inbox-count" data-testid={testId}>
      <span className="pane-state-mark" aria-hidden="true">
        {PANE_STATE_GLYPH[state]}
      </span>
      {count}
    </span>
  );
}

/**
 * The panes that wait for the user and the panes that failed, across
 * sessions. One pane is a click away; more open the inbox.
 */
export function InboxCounts({ attrs }: BuiltinProps) {
  const rows = useAppSelector((ctx) => ctx.activityRows);
  const send = useAppSend();
  const { isDemo } = useAppConfig();
  useEffect(() => {
    if (isDemo) return;
    send({ type: 'REFRESH_ACTIVITY' });
    const timer = setInterval(() => send({ type: 'REFRESH_ACTIVITY' }), COUNTS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [isDemo, send]);

  const counts = activityCounts(rows);
  if (counts.waiting + counts.failed === 0) return null;
  const only = countedPane(rows);
  return (
    <button
      type="button"
      className="statusline-inbox statusline-clickable"
      data-testid="statusline-inbox"
      aria-label={activityCountsLabel(counts)}
      onClick={() => send(only ? { type: 'ACTIVITY_GO', row: only } : { type: 'TOGGLE_ACTIVITY' })}
      {...attrs}
    >
      {counts.waiting > 0 && (
        <InboxCount state={WAITING} count={counts.waiting} testId="statusline-inbox-waiting" />
      )}
      {counts.failed > 0 && (
        <InboxCount state={FAILED} count={counts.failed} testId="statusline-inbox-failed" />
      )}
    </button>
  );
}

/** Host and session open the same switcher, hung from the area that holds them. */
function SwitcherSegment({
  attrs,
  scope,
  className,
  text,
  label,
}: BuiltinProps & { className: string; text: string; label: string }) {
  const open = scope.onSwitcher;
  if (!open) {
    return (
      <span className={className} {...attrs}>
        {text}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={`${className} statusline-clickable`}
      aria-label={label}
      aria-haspopup="menu"
      onClick={(e) => open(e.currentTarget)}
      {...attrs}
    >
      {text}
    </button>
  );
}

export function HostSegment(props: BuiltinProps) {
  return (
    <SwitcherSegment
      {...props}
      className="statusline-host"
      text={props.scope.hostname}
      label={`${props.scope.hostname}, switch session`}
    />
  );
}

export function SessionSegment(props: BuiltinProps) {
  const text = `[${props.scope.sessionName}]`;
  return (
    <SwitcherSegment
      {...props}
      className="statusline-session"
      text={text}
      label={`${text}, switch session`}
    />
  );
}
