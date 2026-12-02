/**
 * A `list` panel (docs/CUSTOMIZATION.md): the rows its `exec` printed, which
 * the host runs and pushes as the item's value. tmuxy draws them, as text;
 * a click or Enter runs a row's action through the same path as a bar's
 * button. While the column holds the keyboard the list reads the tree's
 * keys (`listStep`): j/k or the arrows move, l/h open and fold a row (or
 * leave the column, toward the panes), Enter runs, q closes the column.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppSelector, useAppSend, useBindingOwnsKey } from '../machines/appHooks';
import { isRealFormControl } from '../machines/actors/keyboard/keyFormatting';
import { runRequestEvents } from '../machines/app/actions/runRequest';
import type { SidebarSide } from '../machines/types/domain';
import type { SidebarPanel } from '../domain/ui/panels';
import {
  listKey,
  listStep,
  shownListRows,
  type ListStep,
  type ShownListRow,
} from '../domain/ui/listRows';
import { argsOf } from '../domain/ui/layout';
import { isIcon } from '../domain/menus/icons';
import { MenuIcon } from './menus/MenuIcons';
import '../styles/sidebar-list.css';

const NO_ROWS: readonly never[] = [];

/** While `focused`, the list's keys are worked out by `listStep` and handed to `apply`. */
function useListKeys(
  focused: boolean,
  side: SidebarSide | null,
  state: { rows: readonly ShownListRow[]; selected: number },
  apply: (step: ListStep) => void,
) {
  const bindingOwnsKey = useBindingOwnsKey();
  const ref = useRef({ state, apply });
  ref.current = { state, apply };
  useEffect(() => {
    if (!focused || !side) return;
    // Capture phase, so it runs before the keyboard actor.
    const handler = (e: KeyboardEvent) => {
      if (bindingOwnsKey(e.key) || isRealFormControl(e.target)) return;
      const meaning = listKey(e.key);
      if (meaning === null) {
        // Plain keys stop here, or they would type into the pane behind the
        // column; a chord may be a binding and goes on.
        if (!e.ctrlKey && !e.altKey && !e.metaKey) e.stopImmediatePropagation();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      const { rows, selected } = ref.current.state;
      ref.current.apply(listStep(rows, selected, meaning, side));
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [focused, bindingOwnsKey, side]);
}

export const SidebarList = memo(function SidebarList({
  side,
  area,
  panel,
  focused,
}: {
  /** The column it is drawn in, whose keys it reads; null on the phone's sheet. */
  side: SidebarSide | null;
  /** The area it is placed in, for its `data-area`. */
  area: string;
  panel: SidebarPanel;
  focused: boolean;
}) {
  const send = useAppSend();
  const value = useAppSelector((ctx) => ctx.uiValues[panel.id]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const rows = useMemo(() => shownListRows(value?.rows ?? NO_ROWS, open), [value, open]);
  const selected = Math.max(
    0,
    rows.findIndex((r) => r.key === selectedKey),
  );

  const run = useCallback(
    (shown: ShownListRow) => {
      setSelectedKey(shown.key);
      const { action } = shown.row;
      if (!action) {
        if (shown.hasChildren) setOpen((was) => withKey(was, shown.key, !shown.open));
        return;
      }
      for (const event of runRequestEvents({ action, paneId: null, args: argsOf(shown.row) })) {
        send(event);
      }
    },
    [send],
  );

  useListKeys(focused, side, { rows, selected }, (step) => {
    if (step.kind === 'select') setSelectedKey(step.key);
    else if (step.kind === 'run') run(step.row);
    else if (step.kind === 'fold') setOpen((was) => withKey(was, step.key, step.open));
    else if (step.kind === 'leave' && side) send({ type: 'BLUR_SIDEBAR', side });
    else if (step.kind === 'close' && side) send({ type: 'TOGGLE_SIDEBAR', side });
  });

  return (
    <div
      className="sidebar-list"
      role="tree"
      aria-label={panel.title ?? panel.id}
      data-testid="sidebar-list"
      data-item={panel.id}
      data-area={area}
      data-focused={focused}
    >
      {!value && <p className="sidebar-list-empty">Loading…</p>}
      {value && rows.length === 0 && <p className="sidebar-list-empty">Nothing to show</p>}
      {rows.map((shown, i) => (
        <ListRowView
          key={shown.key}
          shown={shown}
          selected={i === selected}
          onClick={() => run(shown)}
          onTwisty={() => setOpen((was) => withKey(was, shown.key, !shown.open))}
        />
      ))}
    </div>
  );
});

/** `set` with `key` in it or out of it. */
function withKey(set: ReadonlySet<string>, key: string, present: boolean): ReadonlySet<string> {
  const next = new Set(set);
  if (present) next.add(key);
  else next.delete(key);
  return next;
}

function ListRowView({
  shown,
  selected,
  onClick,
  onTwisty,
}: {
  shown: ShownListRow;
  selected: boolean;
  onClick: () => void;
  onTwisty: () => void;
}) {
  const { row, depth, hasChildren, open } = shown;
  return (
    <div
      className={`sidebar-list-row${selected ? ' is-selected' : ''}`}
      role="treeitem"
      aria-selected={selected}
      aria-expanded={hasChildren ? open : undefined}
      style={{ paddingInlineStart: `calc(var(--spacing-2xl) + ${depth} * 1.2em)` }}
      title={row.description ?? row.label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <span
        className="sidebar-list-twisty"
        aria-hidden
        onClick={(e) => {
          if (!hasChildren) return;
          e.stopPropagation();
          onTwisty();
        }}
      >
        {hasChildren ? (open ? '▾' : '▸') : ''}
      </span>
      {isIcon(row.icon) && <MenuIcon name={row.icon} />}
      <span className="sidebar-list-label">{row.label}</span>
      {row.description && <span className="sidebar-list-description">{row.description}</span>}
      {row.badge && <span className="sidebar-list-badge">{row.badge}</span>}
    </div>
  );
}
