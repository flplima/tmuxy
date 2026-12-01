/**
 * What the dynamic items of the layout show (docs/CUSTOMIZATION.md,
 * "Dynamic content"):
 *
 * - `exec` and pushed values come from the host (the `ui-values` event,
 *   `tmuxy_core::host::ui_exec`), by item id.
 * - `text` items are tmux format strings this client has tmux expand, in
 *   band, for its active pane: one `display-message -p` for all of them.
 *
 * Every value is untrusted: drawn as text, its class kept only when it is
 * one plain word.
 */

import { Schema } from 'effect';
import { expandFormat } from '../commandHelpers';
import type { PaneId } from '../ids';
import { UiItemId, type UiAreaEntry } from './layout';

/** One item's value; mirrors `tmuxy_core::ui_layout::ItemValue`. */
export const UiItemValue = Schema.Struct({
  text: Schema.String,
  tooltip: Schema.optional(Schema.String),
  class: Schema.optional(Schema.String),
  percentage: Schema.optional(Schema.Number),
});
export type UiItemValue = Schema.Schema.Type<typeof UiItemValue>;

/** The `ui-values` payload: what every `exec` item and pushed value shows, by id. */
export const UiValues = Schema.Record({ key: UiItemId, value: UiItemValue });
export type UiValues = Schema.Schema.Type<typeof UiValues>;

export const NO_UI_VALUES: UiValues = {};

const CLASS = /^[a-z0-9-]{1,32}$/;

/** A value's class when it is one plain word a theme can match, else nothing. */
export function safeClass(value: UiItemValue | undefined): string | undefined {
  return value?.class !== undefined && CLASS.test(value.class) ? value.class : undefined;
}

/** A value's percentage when it is a number from 0 to 100. */
export function safePercentage(value: UiItemValue | undefined): number | undefined {
  const p = value?.percentage;
  return typeof p === 'number' && p >= 0 && p <= 100 ? Math.round(p) : undefined;
}

/** Between two expanded formats in the one answer: a character a format rarely prints. */
const SEP = '␞';

/** `#[fg=red]`-style runs: tmux's styling, which the line draws in its own style. */
const STYLE_RUN = /#\[[^\]]*\]/g;

/** A format that may run a command (`#()`) is never sent. */
function isSafeFormat(format: string): boolean {
  return !format.includes('#(');
}

/** The `text` items of `entries` whose format tmux can expand, each once. */
export function textFormats(entries: readonly UiAreaEntry[]): ReadonlyArray<[string, string]> {
  const seen = new Set<string>();
  const formats: Array<[string, string]> = [];
  for (const { id, item } of entries) {
    if (item.kind !== 'text' || !item.text || !isSafeFormat(item.text) || seen.has(id)) continue;
    seen.add(id);
    formats.push([id, item.text.split(SEP).join('')]);
  }
  return formats;
}

/** The one query that expands every format for `paneId`. */
export function textItemsQuery(
  paneId: PaneId,
  formats: ReadonlyArray<readonly [string, string]>,
): string {
  return expandFormat(paneId, formats.map(([, format]) => format).join(SEP));
}

/** The answer to `textItemsQuery`, by item id: one line each, styling stripped. */
export function parseTextItems(
  ids: readonly string[],
  output: string,
): Readonly<Record<string, string>> {
  const parts = output.replace(/\n$/, '').split(SEP);
  const values: Record<string, string> = {};
  ids.forEach((id, i) => {
    values[id] = (parts[i] ?? '').replace(STYLE_RUN, '').split('\n')[0] ?? '';
  });
  return values;
}
