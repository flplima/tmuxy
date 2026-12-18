import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { pid } from '../../../test/wire';
import { TmuxOp } from '../../../domain/commands';
import type { AppMachineContext } from '../../types/context';
import { pressKey, spawnKeyboardActor } from './keyboardHarness';

/** Two tiled panes (%3 has the keyboard), a sidebar's pane and a tab strip. */
function drawPanes() {
  document.body.innerHTML = `
    <div class="pane-layout-item" data-pane-id="%3"><span id="in-3"></span></div>
    <div class="pane-layout-item" data-pane-id="%5"><span id="in-5"></span></div>
    <div class="sidebar-terminal" data-pane-id="%7"><span id="sidebar"></span></div>
    <div role="tablist" id="tabs"></div>`;
}
const at = (id: string) => document.getElementById(id)!;
const markedPanes = () =>
  [...document.querySelectorAll('[data-image-drop]')].map((el) => el.getAttribute('data-pane-id'));

interface Drag {
  files?: File[];
  types?: string[];
  relatedTarget?: Element | null;
}

function drag(type: string, on: Element, init: Drag = {}) {
  const { files = [], types = ['Files'], relatedTarget = null } = init;
  const dataTransfer = { files, types, dropEffect: '' };
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    dataTransfer: { value: dataTransfer },
    relatedTarget: { value: relatedTarget },
  });
  on.dispatchEvent(event);
  return { prevented: event.defaultPrevented, dropEffect: dataTransfer.dropEffect };
}

const image = (name = 'shot', type = 'image/png') => new File(['image'], name, { type });

describe('keyboardActor — image drop', () => {
  let handle: ReturnType<typeof spawnKeyboardActor>;
  const upload = vi.fn(async (file: File, _signal: AbortSignal) => `/tmp/${file.name}`);
  const spawn = (overrides: Partial<AppMachineContext> = {}) => {
    handle = spawnKeyboardActor(pid('%3'), overrides, upload);
    handle.events.length = 0;
    return handle;
  };
  beforeEach(() => {
    upload.mockClear();
    drawPanes();
  });
  afterEach(() => {
    handle.actor.stop();
    document.body.innerHTML = '';
  });

  it('marks the pane under the files and pastes their paths into it, not the focused one', async () => {
    const { events } = spawn();
    expect(drag('dragenter', at('in-3'))).toEqual({ prevented: true, dropEffect: 'copy' });
    expect(markedPanes()).toEqual(['%3']);
    drag('dragover', at('in-5'));
    expect(markedPanes()).toEqual(['%5']);

    expect(drag('drop', at('in-5'), { files: [image('a'), image('b')] }).prevented).toBe(true);
    expect(markedPanes()).toEqual([]);
    await vi.waitFor(() =>
      expect(events).toEqual([
        {
          type: 'DISPATCH_OP',
          op: TmuxOp.PasteText({ target: pid('%5'), text: '/tmp/a /tmp/b', singlePane: true }),
        },
      ]),
    );
  });

  it.each([
    ['the drag leaves the window', () => drag('dragleave', at('in-5'))],
    ['Escape is pressed', () => pressKey({ key: 'Escape' })],
    ['the drag ends', () => drag('dragend', at('in-5'))],
    ['the files move off the panes', () => drag('dragover', at('tabs'))],
  ])('takes the mark away when %s', (_, end) => {
    spawn();
    drag('dragover', at('in-5'));
    drag('dragleave', at('in-5'), { relatedTarget: at('in-3') });
    expect(markedPanes()).toEqual(['%5']);
    end();
    expect(markedPanes()).toEqual([]);
  });

  it('leaves a drag that carries no files to the browser', () => {
    const { events } = spawn();
    const text = { types: ['text/plain', 'text/uri-list'] };
    expect(drag('dragover', at('in-5'), text).prevented).toBe(false);
    expect(drag('drop', at('in-5'), text).prevented).toBe(false);
    expect(markedPanes()).toEqual([]);
    expect(events).toEqual([]);
  });

  it.each(['tabs', 'sidebar'])('uploads nothing for a drop on the %s, and keeps the page', (id) => {
    const { events } = spawn();
    expect(drag('dragover', at(id))).toEqual({ prevented: true, dropEffect: 'none' });
    expect(drag('drop', at(id), { files: [image()] }).prevented).toBe(true);
    expect(markedPanes()).toEqual([]);
    expect(upload).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it.each<[string, Partial<AppMachineContext>]>([
    [
      'in copy mode',
      { copyModeStates: { [pid('%5')]: { mode: 'copy' } } as AppMachineContext['copyModeStates'] },
    ],
    ['under the palette', { palette: {} as AppMachineContext['palette'] }],
    ['behind the close question', { pendingClose: {} as AppMachineContext['pendingClose'] }],
  ])('takes no drop on a pane %s', (_, overrides) => {
    const { events } = spawn(overrides);
    expect(drag('dragover', at('in-5'))).toEqual({ prevented: true, dropEffect: 'none' });
    expect(markedPanes()).toEqual([]);
    drag('drop', at('in-5'), { files: [image()] });
    expect(upload).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it('refuses files of another type, or too many, in words about a drop', () => {
    const { events } = spawn();
    drag('drop', at('in-5'), { files: [image('doc', 'application/pdf')] });
    drag('drop', at('in-5'), { files: Array.from({ length: 9 }, () => image()) });
    expect(events).toEqual([
      { type: 'NOTIFY', text: 'Only PNG, JPEG, WebP and GIF images can be dropped here.' },
      { type: 'NOTIFY', text: 'Drop at most 8 images at once.' },
    ]);
    expect(upload).not.toHaveBeenCalled();
  });
});
