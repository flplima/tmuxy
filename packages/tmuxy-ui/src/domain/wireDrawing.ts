/**
 * How a plugin's layout has its tab drawn and its panes dragged
 * (`tmuxy_layout::Drawing`), panes named by number; read by
 * domain/layoutDrawing.ts.
 */

import { Schema } from 'effect';

const Cells = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
});

export const Drawing = Schema.Struct({
  looks: Schema.optional(
    Schema.Record({
      key: Schema.String,
      value: Schema.Struct({
        at: Schema.optional(Schema.Struct({ x: Schema.Number, y: Schema.Number })),
        box: Schema.optional(Cells),
        inset: Schema.optional(Schema.Struct({ left: Schema.Number, right: Schema.Number })),
        opacity: Schema.optional(Schema.Number),
        card: Schema.optional(Schema.Boolean),
      }),
    }),
  ),
  motion: Schema.optional(
    Schema.Struct({
      ms: Schema.Number,
      curve: Schema.Tuple(Schema.Number, Schema.Number, Schema.Number, Schema.Number),
    }),
  ),
  drags: Schema.optional(
    Schema.Array(
      Schema.Struct({
        panes: Schema.Array(Schema.Number),
        not: Schema.optional(Schema.Array(Schema.Number)),
      }),
    ),
  ),
  slots: Schema.optional(
    Schema.Array(
      Schema.Struct({
        place: Schema.Number,
        over: Cells,
        along: Schema.Array(Schema.Number),
        edge: Schema.Literal('top', 'bottom'),
      }),
    ),
  ),
});
export type Drawing = Schema.Schema.Type<typeof Drawing>;
