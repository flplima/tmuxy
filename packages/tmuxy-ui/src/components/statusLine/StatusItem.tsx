/**
 * One item of a status area: a built-in (`StatusBuiltins.tsx`), an `action`
 * button, or a `text` or `exec` value. A value is untrusted: it is drawn as
 * a text node, its class kept only when it is one plain word.
 */

import type { CSSProperties, ReactNode } from 'react';
import { useAppSelector, useAppSend } from '../../machines/appHooks';
import type { UiAreaEntry } from '../../domain/ui/layout';
import { safeClass, safePercentage, type UiItemValue } from '../../domain/ui/itemValues';
import { argsOf, isIcon } from '../menus/specs/layoutMenu';
import { itemAction } from '../menus/specs/menuScope';
import { runRequestEvents } from '../../machines/app/actions/runRequest';
import { MenuIcon } from '../menus/MenuIcons';
import {
  HintLine,
  HostSegment,
  InboxCounts,
  SessionSegment,
  StatusMessage,
  type BuiltinProps,
  type ItemAttrs,
  type StatusScope,
} from './StatusBuiltins';
import type { StatusArea } from './statusAreas';

/** What each `core.status.*` item draws, by id. */
const STATUS_BUILTINS: Readonly<Record<string, (props: BuiltinProps) => ReactNode>> = {
  'core.status.hints': HintLine,
  'core.status.message': StatusMessage,
  'core.status.inbox': InboxCounts,
  'core.status.host': HostSegment,
  'core.status.session': SessionSegment,
};

/** What a `text` or `exec` item shows now: a pushed or run value, else tmux's expansion. */
function useItemValue(id: string, format: string | undefined): UiItemValue | undefined {
  const pushed = useAppSelector((ctx) => ctx.uiValues[id]);
  const expanded = useAppSelector((ctx) =>
    format === undefined ? undefined : ctx.textItemValues[id],
  );
  if (pushed) return pushed;
  return expanded === undefined ? undefined : { text: expanded };
}

function ValueItem({ attrs, entry }: { attrs: ItemAttrs; entry: UiAreaEntry }) {
  const value = useItemValue(entry.id, entry.item.kind === 'text' ? entry.item.text : undefined);
  if (!value?.text) return null;
  const cls = safeClass(value);
  const percentage = safePercentage(value);
  const style =
    percentage === undefined
      ? undefined
      : ({ '--item-percentage': `${percentage}%` } as CSSProperties);
  return (
    <span
      className="statusline-item"
      title={value.tooltip ?? entry.item.title}
      style={style}
      {...attrs}
      {...(cls ? { 'data-class': cls } : {})}
    >
      {value.text}
    </span>
  );
}

function ActionItem({ attrs, entry }: { attrs: ItemAttrs; entry: UiAreaEntry }) {
  const send = useAppSend();
  const action = itemAction(entry.id, entry.item);
  const { icon, title } = entry.item;
  if (!action || (!title && !isIcon(icon))) return null;
  const run = () => {
    const events = runRequestEvents({ action, paneId: null, args: argsOf(entry.item) });
    for (const event of events) send(event);
  };
  return (
    <button
      type="button"
      className="statusline-item statusline-action statusline-clickable"
      title={title ?? action}
      aria-label={title ?? action}
      onClick={run}
      {...attrs}
    >
      {isIcon(icon) && <MenuIcon name={icon} />}
      {title && <span>{title}</span>}
    </button>
  );
}

export function StatusItem({
  area,
  entry,
  scope,
}: {
  area: StatusArea;
  entry: UiAreaEntry;
  scope: StatusScope;
}) {
  const attrs: ItemAttrs = { 'data-item': entry.id, 'data-area': area };
  switch (entry.item.kind) {
    case 'builtin': {
      const Builtin = STATUS_BUILTINS[entry.id];
      return Builtin ? <Builtin attrs={attrs} scope={scope} /> : null;
    }
    case 'action':
      return <ActionItem attrs={attrs} entry={entry} />;
    case 'text':
    case 'exec':
      return <ValueItem attrs={attrs} entry={entry} />;
    default:
      return null;
  }
}
