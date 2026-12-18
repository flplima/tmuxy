/**
 * What the dynamic items of the layout show (docs/CUSTOMIZATION.md,
 * "Dynamic content"):
 *
 * - `exec` and pushed values come from the host (the `ui-values` event,
 *   `tmuxy_core::host::ui_exec`), by item id.
 * - `text` items are tmux format strings this client has tmux expand, in
 *   band, each for its scope (the active pane, a tab, a pane): one
 *   `display-message -p` for all of them, the tabs and panes through tmux's
 *   own `#{W:...}` and `#{P:...}` loops.
 *
 * Every value is untrusted: drawn as text, its class kept only when it is
 * one plain word.
 */

import { Schema } from 'effect';
import { expandFormat } from '../commandHelpers';
import type { PaneId } from '../ids';
import { UI_TEXT_SEPARATORS } from '../tmuxyConstants.gen';
import { UiItemId, type UiAreaEntry } from './layout';

/** One row of a `list` panel; mirrors `tmuxy_core::ui_layout::ListRow`. */
export interface UiListRow {
  readonly label: string;
  readonly icon?: string;
  readonly description?: string;
  readonly badge?: string;
  readonly action?: string;
  readonly args?: { readonly [key: string]: unknown };
  readonly children?: readonly UiListRow[];
}

export const UiListRow: Schema.Schema<UiListRow> = Schema.Struct({
  label: Schema.String,
  icon: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  badge: Schema.optional(Schema.String),
  action: Schema.optional(Schema.String),
  args: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  children: Schema.optional(Schema.Array(Schema.suspend(() => UiListRow))),
});

/** One item's value; mirrors `tmuxy_core::ui_layout::ItemValue`. */
export const UiItemValue = Schema.Struct({
  text: Schema.optionalWith(Schema.String, { default: () => '' }),
  tooltip: Schema.optional(Schema.String),
  class: Schema.optional(Schema.String),
  percentage: Schema.optional(Schema.Number),
  /** A `list` panel's rows. */
  rows: Schema.optional(Schema.Array(UiListRow)),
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

/**
 * Between two expanded formats in the one answer, between a tab's or pane's
 * id and its values, between two of them, and between the scopes:
 * characters a format rarely prints, which no `text` may hold.
 */
const [SEP, FIELD, RECORD, GROUP] = UI_TEXT_SEPARATORS;

/** `#[fg=red]`-style runs: tmux's styling, which the line draws in its own style. */
const STYLE_RUN = /#\[[^\]]*\]/g;

/** The `E:` and `T:` modifiers, which expand a value (a pane's title, its path) as a format again. */
const REEXPANDS = /[{;][ET][:;]/;

/**
 * A format tmux could run a command expanding is never sent: `#()`, or
 * `E:`/`T:` over a value a pane sets (as `tmuxy run` refuses them,
 * `tmuxy_core::command_router::format_runs_a_command`), nor one holding a
 * separator of the query.
 */
function isSafeFormat(format: string): boolean {
  return (
    !format.includes('#(') &&
    !REEXPANDS.test(format) &&
    !UI_TEXT_SEPARATORS.some((sep) => format.includes(sep))
  );
}

/** An item id and its format. */
type TextFormat = readonly [string, string];

/** The `text` items of `entries` whose format tmux can expand, each once. */
export function textFormats(entries: readonly UiAreaEntry[]): readonly TextFormat[] {
  const seen = new Set<string>();
  const formats: TextFormat[] = [];
  for (const { id, item } of entries) {
    if (item.kind !== 'text' || !item.text || !isSafeFormat(item.text) || seen.has(id)) continue;
    seen.add(id);
    formats.push([id, item.text]);
  }
  return formats;
}

/**
 * The formats one refresh expands, by the scope each is expanded for: the
 * client's active pane (the status line, the top bar), every tab (for its
 * own active pane), and every pane of every tab.
 */
export interface TextScopes<T> {
  readonly active: readonly T[];
  readonly tab: readonly T[];
  readonly pane: readonly T[];
}

/** Where a scoped value is kept: `<pane or window id>/<item id>`; the active scope's under the bare id. */
export function textValueKey(id: string, scope?: string): string {
  return scope ? `${scope}/${id}` : id;
}

/**
 * A format put inside a `#{W:...}` or `#{P:...}` loop: a comma or a closing
 * brace outside any `#{...}` of its own would end the loop's argument, so
 * each is escaped (`#,`, `#}`); tmux prints them as they were.
 */
function inLoop(format: string): string {
  let depth = 0;
  let out = '';
  for (let i = 0; i < format.length; i++) {
    const ch = format[i];
    const next = format[i + 1];
    if (ch === '#' && next !== undefined && ',#{}:'.includes(next)) {
      if (next === '{') depth++;
      out += ch + next;
      i++;
    } else if (ch === '}' && depth > 0) {
      depth--;
      out += ch;
    } else {
      out += depth === 0 && (ch === ',' || ch === '}') ? `#${ch}` : ch;
    }
  }
  return out;
}

/** One tab's or pane's record: its id, then each format. */
function record(id: string, formats: readonly TextFormat[]): string {
  return `${id}${FIELD}${formats.map(([, format]) => inLoop(format)).join(SEP)}${RECORD}`;
}

/** The one query that expands every format, each in its scope, from `paneId`'s session. */
export function textItemsQuery(paneId: PaneId, formats: TextScopes<TextFormat>): string {
  const { active, tab, pane } = formats;
  const groups = [
    active.map(([, format]) => format).join(SEP),
    tab.length > 0 ? `#{W:${record('#{window_id}', tab)}}` : '',
    pane.length > 0 ? `#{W:#{P:${record('#{pane_id}', pane)}}}` : '',
  ];
  return expandFormat(paneId, groups.join(GROUP));
}

/** One expanded value: its first line, styling stripped. */
const plain = (value: string | undefined) =>
  (value ?? '').replace(STYLE_RUN, '').split('\n')[0] ?? '';

/** The answer to `textItemsQuery`, by `textValueKey`. */
export function parseTextItems(
  ids: TextScopes<string>,
  output: string,
): Readonly<Record<string, string>> {
  const [active = '', tabs = '', panes = ''] = output.replace(/\n$/, '').split(GROUP);
  const values: Record<string, string> = {};
  const parts = active.split(SEP);
  ids.active.forEach((id, i) => {
    values[id] = plain(parts[i]);
  });
  const readRecords = (text: string, scopedIds: readonly string[]) => {
    for (const rec of text.split(RECORD)) {
      const at = rec.indexOf(FIELD);
      if (at < 0) continue;
      const scope = rec.slice(0, at).trim();
      const fields = rec.slice(at + FIELD.length).split(SEP);
      scopedIds.forEach((id, i) => {
        values[textValueKey(id, scope)] = plain(fields[i]);
      });
    }
  };
  readRecords(tabs, ids.tab);
  readRecords(panes, ids.pane);
  return values;
}
