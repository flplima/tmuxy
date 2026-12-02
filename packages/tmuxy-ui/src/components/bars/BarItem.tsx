/**
 * One item of a bar's area, in any bar: a built-in the bar draws, an
 * `action` button, or a `text` or `exec` value. A value is untrusted: it is
 * drawn as a text node, its class kept only when it is one plain word. Every
 * item carries `data-item` and `data-area` (docs/CUSTOMIZATION.md), on its
 * own root or, for a built-in, on a wrapper that draws no box of its own.
 */

import type { CSSProperties, ReactNode } from 'react';
import { useAppSelector, useAppSend } from '../../machines/appHooks';
import type { UiAreaEntry, UiAreaId } from '../../domain/ui/layout';
import type { PaneId, WindowId } from '../../domain/ids';
import {
  safeClass,
  safePercentage,
  textValueKey,
  type UiItemValue,
} from '../../domain/ui/itemValues';
import { argsOf } from '../../domain/ui/layout';
import { isIcon } from '../../domain/menus/icons';
import { itemAction } from '../menus/specs/menuScope';
import { runRequestEvents } from '../../machines/app/actions/runRequest';
import { MenuIcon } from '../menus/MenuIcons';
import './bars.css';

/** The attributes every item carries: documented API for themes (docs/CUSTOMIZATION.md). */
export interface ItemAttrs {
  readonly 'data-item': string;
  readonly 'data-area': string;
  readonly 'data-class'?: string;
}

/** The pane or tab an item is drawn for; neither means the active pane. */
export interface ItemScope {
  readonly paneId?: PaneId;
  readonly windowId?: WindowId;
}

/** The bar's own classes for the items it draws: its font, colours and spacing. */
export interface BarClasses {
  readonly value: string;
  readonly action: string;
}

/** What an item of a kind every bar draws the same way is handed. */
interface KindProps {
  attrs: ItemAttrs;
  entry: UiAreaEntry;
  scope: ItemScope;
  className: string;
}

/** What a `text` or `exec` item shows now: a pushed or run value, else tmux's expansion for its scope. */
function useItemValue(entry: UiAreaEntry, scope: ItemScope): UiItemValue | undefined {
  const { id, item } = entry;
  const key = textValueKey(id, scope.paneId ?? scope.windowId);
  const pushed = useAppSelector((ctx) => ctx.uiValues[id]);
  const expanded = useAppSelector((ctx) =>
    item.kind === 'text' && item.text !== undefined ? ctx.textItemValues[key] : undefined,
  );
  if (pushed) return pushed;
  return expanded === undefined ? undefined : { text: expanded };
}

function ValueItem({ attrs, entry, scope, className }: KindProps) {
  const value = useItemValue(entry, scope);
  if (!value?.text) return null;
  const cls = safeClass(value);
  const percentage = safePercentage(value);
  const style =
    percentage === undefined
      ? undefined
      : ({ '--item-percentage': `${percentage}%` } as CSSProperties);
  return (
    <span
      className={className}
      title={value.tooltip ?? entry.item.title}
      style={style}
      {...attrs}
      {...(cls ? { 'data-class': cls } : {})}
    >
      {value.text}
    </span>
  );
}

function ActionItem({ attrs, entry, scope, className }: KindProps) {
  const send = useAppSend();
  const action = itemAction(entry.id, entry.item);
  const { icon, title } = entry.item;
  if (!action || (!title && !isIcon(icon))) return null;
  const run = () => {
    const paneId = scope.paneId ?? null;
    for (const event of runRequestEvents({ action, paneId, args: argsOf(entry.item) })) {
      send(event);
    }
  };
  return (
    <button
      type="button"
      className={className}
      title={title ?? action}
      aria-label={title ?? action}
      onClick={(e) => {
        e.stopPropagation();
        run();
      }}
      {...attrs}
    >
      {isIcon(icon) && <MenuIcon name={icon} />}
      {title && <span>{title}</span>}
    </button>
  );
}

/** A built-in, wrapped so it carries the item's attributes without a box of its own. */
export function BuiltinSlot({ attrs, children }: { attrs: ItemAttrs; children: ReactNode }) {
  if (children === null || children === undefined || children === false) return null;
  return (
    <span className="bar-builtin" {...attrs}>
      {children}
    </span>
  );
}

export function BarItem({
  area,
  entry,
  builtin,
  scope = {},
  classes,
}: {
  area: UiAreaId;
  entry: UiAreaEntry;
  /** Draws a `builtin` item of this bar, with the attributes on its root; null for one it has not. */
  builtin: (id: string, attrs: ItemAttrs) => ReactNode;
  scope?: ItemScope;
  classes: BarClasses;
}) {
  const attrs: ItemAttrs = { 'data-item': entry.id, 'data-area': area };
  switch (entry.item.kind) {
    case 'builtin':
      return builtin(entry.id, attrs);
    case 'action':
      return <ActionItem attrs={attrs} entry={entry} scope={scope} className={classes.action} />;
    case 'text':
    case 'exec':
      return <ValueItem attrs={attrs} entry={entry} scope={scope} className={classes.value} />;
    default:
      return null;
  }
}

/** Every item of one area, in order. */
export function AreaItems({
  area,
  entries,
  builtin,
  scope,
  classes,
}: {
  area: UiAreaId;
  entries: readonly UiAreaEntry[];
  builtin: (id: string, attrs: ItemAttrs) => ReactNode;
  scope?: ItemScope;
  classes: BarClasses;
}) {
  return (
    <>
      {entries.map((entry) => (
        <BarItem
          key={entry.id}
          area={area}
          entry={entry}
          builtin={builtin}
          scope={scope}
          classes={classes}
        />
      ))}
    </>
  );
}
