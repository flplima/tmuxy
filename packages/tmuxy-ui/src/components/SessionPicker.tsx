/**
 * A combobox rather than a menu: the keyboard stays in the text box, where
 * typing has to go, and the arrows move a highlight through the list instead
 * of the focus (`aria-activedescendant`).
 */

import { useEffect, useId, useRef, useState } from 'react';
import { useAppSelector } from '../machines/appHooks';
import { NEW_SESSION_ID, sessionSwitcherSpec } from './menus/specs/sessionSwitcher';
import type { AppMenuNode } from './menus/specs/actions';
import { ComboboxInput } from './ComboboxInput';
import { MenuIcon } from './menus/MenuIcons';
import { dataAttributes } from './menus/SpecMenu';
import { useMenuEnv } from './menus/menuEnv';
import { useActiveOptionInView } from './useActiveOptionInView';
import './SessionPicker.css';

export type SwitcherItem = Extract<AppMenuNode, { kind: 'item' }>;

const CONNECT_ID = 'session-connect';

/** A session or server the filter matched, not one of the fixed items. */
const isNamed = (item: SwitcherItem) => item.id !== CONNECT_ID && item.id !== NEW_SESSION_ID;

interface SessionPickerProps {
  onChoose: (item: SwitcherItem) => void;
  /** Escape in the filter box. The overlay leaves it out: it has nothing to close. */
  onEscape?: () => void;
  /** False on the detached overlay: the connect flow opens a float, which needs a session. */
  withConnect?: boolean;
  /** True on the detached overlay: a new session is offered first. */
  withNewSession?: boolean;
}

export function SessionPicker({
  onChoose,
  onEscape,
  withConnect = true,
  withNewSession = false,
}: SessionPickerProps) {
  const env = useMenuEnv();
  const [query, setQuery] = useState('');
  const spec = useAppSelector((ctx) => sessionSwitcherSpec(ctx, env, query, { withNewSession }));
  const nodes = withConnect
    ? spec
    : spec.filter((n) => !(n.kind === 'item' && n.id === CONNECT_ID));
  const items = nodes.filter((n): n is SwitcherItem => n.kind === 'item');

  // The highlight starts on the session you are on, so the arrows step from
  // where you are; once you type, it moves to the first match. The new
  // session is first in the list but never the match a filter lands on:
  // Enter after a few letters picks that session, not one named after them.
  const [activeId, setActiveId] = useState<string | null>(
    () => items.find((item) => item.data?.current)?.id ?? null,
  );
  const startIndex = query.trim() === '' ? 0 : items.findIndex(isNamed);
  const activeIndex = Math.max(
    0,
    activeId === null ? startIndex : items.findIndex((item) => item.id === activeId),
  );
  const active: SwitcherItem | undefined = items[activeIndex];

  const baseId = useId();
  const listId = `${baseId}-list`;
  const optionId = (item: SwitcherItem) => `${baseId}-${item.id}`;

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => inputRef.current?.focus({ preventScroll: true }), []);
  useActiveOptionInView(listRef, active?.id);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    const step = (by: number) => {
      if (items.length === 0) return;
      setActiveId(items[(activeIndex + by + items.length) % items.length].id);
    };
    switch (event.key) {
      case 'ArrowDown':
        step(1);
        break;
      case 'ArrowUp':
        step(-1);
        break;
      case 'Enter':
        if (active) onChoose(active);
        break;
      case 'Escape':
        if (!onEscape) return;
        onEscape();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const named = items.some(isNamed);

  return (
    <div className="session-picker">
      <ComboboxInput
        inputRef={inputRef}
        className="session-picker-filter"
        label="Filter sessions"
        listId={listId}
        activeId={active ? optionId(active) : undefined}
        placeholder="Filter sessions…"
        value={query}
        onValue={(value) => {
          setQuery(value);
          setActiveId(null);
        }}
        onKeyDown={onKeyDown}
      />
      <div
        ref={listRef}
        id={listId}
        role="listbox"
        aria-label="Sessions"
        className="session-picker-list"
      >
        {nodes.map((node, index) => {
          if (node.kind === 'header') {
            return (
              <div
                key={`header-${node.label}`}
                className="session-picker-header"
                role="presentation"
              >
                {node.label}
              </div>
            );
          }
          if (node.kind === 'separator') {
            return (
              <div key={`sep-${index}`} className="session-picker-divider" role="presentation" />
            );
          }
          if (node.kind !== 'item') return null;
          const selected = node.id === active?.id;
          return (
            <div
              key={node.id}
              id={optionId(node)}
              role="option"
              aria-selected={selected}
              className={`session-picker-item${selected ? ' is-active' : ''}${
                node.className ? ` ${node.className}` : ''
              }`}
              data-testid={node.testId}
              {...dataAttributes(node.data)}
              // Hover moves the highlight; the press must not take the focus
              // out of the filter box.
              onPointerMove={() => setActiveId(node.id)}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => onChoose(node)}
            >
              <span className="menu-item-lead" aria-hidden="true">
                {node.icon && <MenuIcon name={node.icon} />}
              </span>
              <span className="session-picker-label" title={node.label}>
                {node.label}
              </span>
            </div>
          );
        })}
        {!named && (
          <div className="session-picker-empty" role="presentation">
            {query.trim() === '' ? 'No other sessions' : `No session matches “${query.trim()}”`}
          </div>
        )}
      </div>
    </div>
  );
}
