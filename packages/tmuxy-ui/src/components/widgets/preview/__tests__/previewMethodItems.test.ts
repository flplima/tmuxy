import { describe, expect, it } from 'vitest';
import { previewWidget } from '../definition';
import type { PageMethod } from '../../../../domain/preview';
import type { AppMachineContext } from '../../../../machines/types/context';
import { pid } from '../../../../test/wire';

const PANE = pid('%1');
const method = (name: string, title: string | null, args: PageMethod['args'] = []): PageMethod => ({
  name,
  title,
  args,
});

/** The pane menu's items for a pane whose page declares `methods`. */
const items = (methods: readonly PageMethod[]) =>
  previewWidget.selectMenuItems!(
    { previewMethods: { [PANE]: methods } } as unknown as AppMachineContext,
    PANE,
    [],
  ).flatMap((node) => (node.kind === 'item' ? [node] : []));

describe("a preview pane's menu entries for its page's methods", () => {
  it('lists a titled method with no required argument, labelled by its title, before Close Preview', () => {
    const list = items([method('reset', 'Reset board')]);
    expect(list.map((i) => i.label)).toEqual(['Reset board', 'Close Preview']);
    expect(list[0].action).toEqual({
      kind: 'event',
      event: { type: 'CALL_PREVIEW_METHOD', paneId: PANE, method: 'reset' },
    });
  });

  it('lists a method whose arguments are all optional', () => {
    const optional = [{ name: 'color', type: 'string', optional: true }];
    expect(items([method('paint', 'Paint', optional)]).map((i) => i.label)).toEqual([
      'Paint',
      'Close Preview',
    ]);
  });

  it('leaves out a method with no title, and one that needs an argument', () => {
    const needed = [{ name: 'name', type: 'string', optional: false }];
    const list = items([method('hang', null), method('rename', 'Rename...', needed)]);
    expect(list.map((i) => i.label)).toEqual(['Close Preview']);
  });

  it('is only Close Preview for a page with no methods', () => {
    expect(items([]).map((i) => i.label)).toEqual(['Close Preview']);
  });
});
