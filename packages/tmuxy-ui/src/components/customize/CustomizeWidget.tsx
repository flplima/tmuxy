/**
 * Customize, the `customize` widget (View > Customize…, `core.customize.toggle`,
 * opens it in a tab of its own): every area of the chrome, the items in it and
 * the ones it could take. Each button sends one `EDIT_UI_LAYOUT`, the edit
 * `tmuxy ui hide`, `unhide`, `move` and `reset` make; the host writes the
 * state layer and pushes the new layout, which redraws both the chrome and
 * this panel. What `ui.toml` sets is shown as such and has no buttons. It
 * closes as any pane does. A row's grip drags it to another place or area:
 * the drop sends the edit the buttons and `tmuxy ui move` send
 * (useCustomizeDrag).
 */

import { Fragment, useEffect, useRef } from 'react';
import { useAppSelector, useAppSend } from '../../machines/appHooks';
import { layoutOrDefaults } from '../../domain/ui/defaultLayout';
import type { UiAreaId, UiLayout, UiLayoutEdit } from '../../domain/ui/layout';
import {
  addEdit,
  customizeArea,
  CUSTOMIZE_GROUPS,
  hideEdit,
  isMenuArea,
  moveEdit,
  moveTargets,
  resetEdit,
  showEdit,
  stepEdit,
  type CustomizeRow,
} from '../../domain/ui/customize';
import {
  dragSentence,
  dropLineAt,
  isHeld,
  landsIn,
  useCustomizeDrag,
  type CustomizeDragView,
} from './useCustomizeDrag';
import { Grip, type GripProps } from './CustomizeDragParts';
import { useSwallowedTyping } from '../widgets/useSwallowedTyping';
import { selectPaneHoldsKeyboard } from '../../machines/selectors/keyboard';
import type { WidgetProps } from '../widgets/registry';
import './CustomizeWidget.css';

type Edit = (edit: UiLayoutEdit | null) => void;

/** A drag in progress, and the handlers of every grip. */
interface Drag {
  view: CustomizeDragView | null;
  gripProps: GripProps;
}

const PINNED = 'set in ui.toml';

/** Where a held row would land. */
const DROP_LINE = <li className="customize-drop-line" aria-hidden="true" />;

/** A row's control column (`.customize-controls`): every row's controls line up. */
type Slot = 'up' | 'down' | 'last';

function Button({
  label,
  title,
  onClick,
  slot,
}: {
  label: string;
  title: string;
  onClick: () => void;
  slot?: Slot;
}) {
  return (
    <button
      type="button"
      className="customize-button"
      data-slot={slot}
      title={title}
      aria-label={title}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function MoveTo({
  layout,
  area,
  id,
  edit,
}: {
  layout: UiLayout;
  area: UiAreaId;
  id: string;
  edit: Edit;
}) {
  const targets = moveTargets(layout, area, id);
  if (targets.length === 0) return null;
  return (
    <select
      className="customize-move"
      aria-label={`Move ${id} to`}
      value=""
      onChange={(e) => edit(moveEdit(e.target.value as UiAreaId, id))}
    >
      <option value="">Move to…</option>
      {targets.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </select>
  );
}

interface RowProps {
  layout: UiLayout;
  area: UiAreaId;
  rows: readonly CustomizeRow[];
  index: number;
  edit: Edit;
  drag: Drag;
}

function PlacedRow({ layout, area, rows, index, edit, drag }: RowProps) {
  const row = rows[index];
  if (!row) return null;
  const menu = isMenuArea(area);
  return (
    <li
      className="customize-row"
      data-customize-item={row.id}
      data-hidden={row.hidden || undefined}
      data-held={isHeld(drag.view, area, row.id, true) || undefined}
    >
      {!menu && <Grip area={area} row={row} placed {...drag} />}
      <span className="customize-title">{row.title}</span>
      <span className="customize-id">{row.id}</span>
      <span className="customize-controls">
        {row.locked ? (
          <span className="customize-pinned">{PINNED}</span>
        ) : row.hidden ? (
          <Button
            label="Show"
            title={`Show ${row.title}`}
            slot="last"
            onClick={() => edit(showEdit(area, row.id))}
          />
        ) : (
          <>
            {!menu && (
              <>
                <Button
                  label="↑"
                  title={`Move ${row.title} up`}
                  slot="up"
                  onClick={() => edit(stepEdit(area, rows, index, -1))}
                />
                <Button
                  label="↓"
                  title={`Move ${row.title} down`}
                  slot="down"
                  onClick={() => edit(stepEdit(area, rows, index, 1))}
                />
                <MoveTo layout={layout} area={area} id={row.id} edit={edit} />
              </>
            )}
            <Button
              label="Hide"
              title={`Hide ${row.title}`}
              slot="last"
              onClick={() => edit(hideEdit(area, row.id))}
            />
          </>
        )}
      </span>
    </li>
  );
}

function Unplaced({
  area,
  rows,
  edit,
  drag,
}: {
  area: UiAreaId;
  rows: readonly CustomizeRow[];
  edit: Edit;
  drag: Drag;
}) {
  if (rows.length === 0) return null;
  return (
    <details className="customize-unplaced">
      <summary>Add an item ({rows.length})</summary>
      <ul className="customize-list">
        {rows.map((row) => (
          <li
            key={row.id}
            className="customize-row"
            data-customize-item={row.id}
            data-held={isHeld(drag.view, area, row.id, false) || undefined}
          >
            <Grip area={area} row={row} placed={false} {...drag} />
            <span className="customize-title">{row.title}</span>
            <span className="customize-id">
              {row.elsewhere ? `${row.id} · in ${row.elsewhere}` : row.id}
            </span>
            <span className="customize-controls">
              {row.locked ? (
                <span className="customize-pinned">{PINNED}</span>
              ) : (
                <Button
                  label="Add"
                  title={`Add ${row.title} to ${area}`}
                  slot="last"
                  onClick={() => edit(addEdit(area, row))}
                />
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

interface AreaProps {
  layout: UiLayout;
  area: UiAreaId;
  edit: Edit;
  drag: Drag;
}

/** While a row is held: whether this area takes it, and whether it is the one under the pointer. */
function dropState(view: CustomizeDragView | null, area: UiAreaId) {
  if (!view) return {};
  return {
    'data-drop': view.takes.includes(area) ? 'takes' : 'refuses',
    'data-drop-over': landsIn(view, area) || undefined,
  };
}

function AreaSection({ layout, area, edit, drag }: AreaProps) {
  const model = customizeArea(layout, area);
  const line = dropLineAt(drag.view, area, model.rows);
  return (
    <section
      className="customize-area"
      data-customize-area={area}
      aria-label={area}
      {...dropState(drag.view, area)}
    >
      <header className="customize-area-head">
        <h4>{area}</h4>
        {model.pinned ? (
          <span className="customize-pinned">{PINNED}</span>
        ) : (
          <Button label="Reset" title={`Reset ${area}`} onClick={() => edit(resetEdit(area))} />
        )}
      </header>
      <ul className="customize-list" data-drop-list>
        {model.rows.map((row, index) => (
          <Fragment key={row.id}>
            {index === line && DROP_LINE}
            <PlacedRow
              layout={layout}
              area={area}
              rows={model.rows}
              index={index}
              edit={edit}
              drag={drag}
            />
          </Fragment>
        ))}
        {line === model.rows.length && DROP_LINE}
      </ul>
      <Unplaced area={area} rows={model.unplaced} edit={edit} drag={drag} />
    </section>
  );
}

/**
 * The panel, drawn in its pane's box: it scrolls there, a drag's edge scroll
 * is that box's edges, and while the pane holds the keyboard the focus is in
 * the panel, so Tab walks its controls and Enter presses them; a plain key
 * reaches no shell (useSwallowedTyping), a chord still reaches the app.
 */
export function CustomizeWidget({ paneId }: WidgetProps) {
  const hostLayout = useAppSelector((ctx) => ctx.uiLayout);
  const active = useAppSelector((ctx) => selectPaneHoldsKeyboard(ctx, paneId));
  const send = useAppSend();
  const panelRef = useRef<HTMLDivElement>(null);
  const layout = layoutOrDefaults(hostLayout);
  const edit: Edit = (change) => {
    if (change) send({ type: 'EDIT_UI_LAYOUT', ...change });
  };
  const drag = useCustomizeDrag({ layout, panelRef, edit });
  useSwallowedTyping(active);
  useEffect(() => {
    const panel = panelRef.current;
    if (active && panel && !panel.contains(document.activeElement)) {
      panel.focus({ preventScroll: true });
    }
  }, [active]);
  return (
    <div
      ref={panelRef}
      className="customize"
      data-testid="customize-panel"
      role="region"
      aria-label="Customize"
      tabIndex={-1}
      data-dragging={drag.view ? true : undefined}
    >
      <div className="customize-head">
        <h3>Customize</h3>
        <Button label="Reset All" title="Reset every area" onClick={() => edit(resetEdit())} />
      </div>
      {CUSTOMIZE_GROUPS.map((group) => (
        <section key={group.title} className="customize-group">
          <h3 className="customize-group-title">{group.title}</h3>
          {group.areas.map((area) => (
            <AreaSection key={area} layout={layout} area={area} edit={edit} drag={drag} />
          ))}
        </section>
      ))}
      <div className="customize-said" aria-live="polite">
        {dragSentence(drag.view)}
      </div>
    </div>
  );
}
