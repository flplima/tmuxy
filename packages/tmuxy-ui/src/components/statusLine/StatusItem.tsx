/**
 * One item of a status area: a built-in (`StatusBuiltins.tsx`), or any
 * other kind through the bars' shared renderer (`components/bars/BarItem.tsx`).
 */

import type { ReactNode } from 'react';
import type { UiAreaEntry } from '../../domain/ui/layout';
import { BarItem, type BarClasses, type ItemAttrs } from '../bars/BarItem';
import {
  HintLine,
  HostSegment,
  InboxCounts,
  SessionSegment,
  StatusMessage,
  type BuiltinProps,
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

const STATUS_CLASSES: BarClasses = {
  value: 'statusline-item',
  action: 'statusline-item statusline-action statusline-clickable',
};

export function StatusItem({
  area,
  entry,
  scope,
}: {
  area: StatusArea;
  entry: UiAreaEntry;
  scope: StatusScope;
}) {
  const builtin = (id: string, attrs: ItemAttrs) => {
    const Builtin = STATUS_BUILTINS[id];
    return Builtin ? <Builtin attrs={attrs} scope={scope} /> : null;
  };
  return <BarItem area={area} entry={entry} builtin={builtin} classes={STATUS_CLASSES} />;
}
