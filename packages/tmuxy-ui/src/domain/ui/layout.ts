/**
 * The layout of the chrome as the host pushes it (the `ui-layout` event,
 * `tmuxy_core::ui_layout`, docs/CUSTOMIZATION.md): every area's ordered item
 * ids, every item, and what the user's `ui.toml` pins.
 *
 * The payload is untrusted: it is decoded strictly here, and the selectors
 * skip an id that names no item rather than draw it.
 */

import { Schema } from 'effect';
import { UI_AREAS, UI_ITEM_KINDS } from '../tmuxyConstants.gen';
import type { ActionArgs } from '../actions/registry';

/** A named place that holds an ordered list of item ids. */
export type UiAreaId = (typeof UI_AREAS)[number];

export const UiItemKind = Schema.Literal(...UI_ITEM_KINDS);
export type UiItemKind = Schema.Schema.Type<typeof UiItemKind>;

/** `<prefix>.<name>`: lowercase letters, digits, `.` and `-`. */
export const UiItemId = Schema.String.pipe(Schema.pattern(/^[a-z0-9-]+\.[a-z0-9.-]+$/));

/** One item, every key a layer set; mirrors `tmuxy_core::ui_layout::ItemDef`. */
export const UiItem = Schema.Struct({
  kind: UiItemKind,
  title: Schema.optional(Schema.String),
  icon: Schema.optional(Schema.String),
  when: Schema.optional(Schema.String),
  hidden: Schema.optional(Schema.Boolean),
  action: Schema.optional(Schema.String),
  args: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  /** A tmux format string, expanded by tmux. */
  text: Schema.optional(Schema.String),
  exec: Schema.optional(Schema.Array(Schema.String)),
  interval: Schema.optional(Schema.Number),
  timeout: Schema.optional(Schema.Number),
  /** A submenu's entries. */
  items: Schema.optional(Schema.Array(UiItemId)),
  view: Schema.optional(Schema.Literal('builtin', 'pane', 'list', 'page')),
  page: Schema.optional(Schema.String),
  /** A plugin's `page` panel: its data file, inside the plugin's state dir. */
  data: Schema.optional(Schema.String),
});
export type UiItem = Schema.Schema.Type<typeof UiItem>;

/** The `ui-layout` payload. An area a newer host adds is kept and ignored. */
export const UiLayout = Schema.Struct({
  areas: Schema.Record({ key: Schema.String, value: Schema.Array(UiItemId) }),
  items: Schema.Record({ key: UiItemId, value: UiItem }),
  /** The ids `ui.toml` names: shown as set there, never changed by the app. */
  pinned: Schema.Array(UiItemId),
  /** The areas whose whole list `ui.toml` sets. */
  pinnedAreas: Schema.Array(Schema.String),
});
export type UiLayout = Schema.Schema.Type<typeof UiLayout>;

/**
 * One change to the state layer, as `tmuxy ui hide`, `unhide`, `move` and
 * `reset` make it (`edit_ui_layout`): `hide` and `unhide` an `id` in `area`
 * or everywhere, `move` an `id` into `area` (`first`, `before` or `after`
 * an id, else last), `reset` one `area` or all of it.
 */
export const UiLayoutEdit = Schema.Struct({
  op: Schema.Literal('hide', 'unhide', 'move', 'reset'),
  id: Schema.optional(Schema.String),
  area: Schema.optional(Schema.String),
  before: Schema.optional(Schema.String),
  after: Schema.optional(Schema.String),
  first: Schema.optional(Schema.Boolean),
});
export type UiLayoutEdit = Schema.Schema.Type<typeof UiLayoutEdit>;

/** Before the host has said anything, and on a host that has no layout: every surface draws its default. */
export const EMPTY_UI_LAYOUT: UiLayout = { areas: {}, items: {}, pinned: [], pinnedAreas: [] };

/** An item in an area: its id and its definition. */
export interface UiAreaEntry {
  readonly id: string;
  readonly item: UiItem;
}

const NO_ENTRIES: readonly UiAreaEntry[] = [];

/** Per layout, per area, the entries already worked out: the same array while the layout is the same. */
const areaCache = new WeakMap<UiLayout, Map<UiAreaId, readonly UiAreaEntry[]>>();

/**
 * The ordered items of `area`: each id that names an item, once, hidden
 * ones left out. Empty means the surface draws its built-in default.
 */
export function uiAreaItems(layout: UiLayout, area: UiAreaId): readonly UiAreaEntry[] {
  let cached = areaCache.get(layout);
  if (!cached) {
    cached = new Map();
    areaCache.set(layout, cached);
  }
  const hit = cached.get(area);
  if (hit) return hit;
  const seen = new Set<string>();
  const entries: UiAreaEntry[] = [];
  for (const id of layout.areas[area] ?? []) {
    const item = uiItem(layout, id);
    if (!item || item.hidden || seen.has(id)) continue;
    seen.add(id);
    entries.push({ id, item });
  }
  const result = entries.length === 0 ? NO_ENTRIES : entries;
  cached.set(area, result);
  return result;
}

/** An item's definition, or null when the layout has no such item. */
export function uiItem(layout: UiLayout, id: string): UiItem | null {
  return Object.prototype.hasOwnProperty.call(layout.items, id) ? (layout.items[id] ?? null) : null;
}

/** Whether `ui.toml` sets `id`: the app shows it as "set in ui.toml" and leaves it alone. */
export function isUiItemPinned(layout: UiLayout, id: string): boolean {
  return layout.pinned.includes(id);
}

/** Whether `ui.toml` sets the whole list of `area`. */
export function isUiAreaPinned(layout: UiLayout, area: UiAreaId): boolean {
  return layout.pinnedAreas.includes(area);
}

/** An item's `args` the action can take: strings, numbers and booleans. */
export function argsOf(item: Pick<UiItem, 'args'>): ActionArgs {
  const args: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(item.args ?? {})) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      args[key] = value;
    }
  }
  return args;
}
