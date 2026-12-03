/**
 * The grip a Customize row is held by.
 */

import type { UiAreaId } from '../../domain/ui/layout';
import { canDrag } from '../../domain/ui/customizeDrag';
import type { CustomizeRow } from '../../domain/ui/customize';
import { isHeld, type CustomizeDragView, type useCustomizeDrag } from './useCustomizeDrag';

export type GripProps = ReturnType<typeof useCustomizeDrag>['gripProps'];

/**
 * The grip at a row's left end: a press and a move pick the row up. Out of
 * the tab order: the up and down buttons are the keyboard's way. A row that
 * cannot move keeps the room, so every title lines up.
 */
export function Grip({
  area,
  row,
  placed,
  gripProps,
  view,
}: {
  area: UiAreaId;
  row: CustomizeRow;
  placed: boolean;
  gripProps: GripProps;
  view: CustomizeDragView | null;
}) {
  if (!canDrag(area, row)) return <span className="customize-grip" aria-hidden="true" />;
  return (
    <button
      type="button"
      className="customize-grip"
      tabIndex={-1}
      title={`Drag ${row.title}`}
      aria-label={`Drag ${row.title}`}
      data-held={isHeld(view, area, row.id, placed) || undefined}
      {...gripProps(area, row, placed)}
    >
      ⠿
    </button>
  );
}
