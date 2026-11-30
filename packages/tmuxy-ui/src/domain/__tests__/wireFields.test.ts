import { describe, test, expect } from 'vitest';
import type { Schema } from 'effect';
import {
  KeyBinding,
  KeyBindings,
  PaneDelta,
  ServerDelta,
  ServerState,
  WindowDelta,
  WireImagePlacement,
  WirePane,
  WireWindow,
} from '../wire';
import { WIRE_FIELDS } from '../wireFields.gen';

/**
 * Each struct tmuxy-core sends (by its Rust name, as `wireFields.gen.ts` lists
 * them) and the schema the client decodes it with. A struct the generator
 * gains needs its schema here, or this file does not type-check.
 */
const SCHEMAS = {
  TmuxState: ServerState,
  TmuxPane: WirePane,
  TmuxWindow: WireWindow,
  TmuxDelta: ServerDelta,
  PaneDelta,
  WindowDelta,
  ImagePlacement: WireImagePlacement,
  KeyBindings,
  KeyBinding,
} satisfies Record<keyof typeof WIRE_FIELDS, { readonly fields: Schema.Struct.Fields }>;

type Rust = keyof typeof WIRE_FIELDS;
type RustFields<N extends Rust> = (typeof WIRE_FIELDS)[N][number];
type SchemaFields<N extends Rust> = keyof Schema.Schema.Encoded<(typeof SCHEMAS)[N]>;
/** `true` only when the two unions of keys are the same. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

describe('the wire schemas are the Rust structs', () => {
  test('each schema type has exactly its struct’s keys', () => {
    // A field one side has and the other lacks turns its entry's type to
    // `false`, and `true` no longer type-checks.
    const same: { [N in Rust]: Same<SchemaFields<N>, RustFields<N>> } = {
      TmuxState: true,
      TmuxPane: true,
      TmuxWindow: true,
      TmuxDelta: true,
      PaneDelta: true,
      WindowDelta: true,
      ImagePlacement: true,
      KeyBindings: true,
      KeyBinding: true,
    };
    expect(Object.values(same).every(Boolean)).toBe(true);
  });

  test.each(Object.keys(WIRE_FIELDS) as Rust[])('%s decodes with exactly its fields', (name) => {
    const schemaKeys = Object.keys(SCHEMAS[name].fields).sort();
    expect(schemaKeys).toEqual([...WIRE_FIELDS[name]].sort());
  });
});
