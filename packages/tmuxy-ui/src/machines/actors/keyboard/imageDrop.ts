/**
 * Image files dragged from outside the page and dropped on a pane: the pane
 * under the pointer is marked while they are over it, and the drop hands them
 * to the upload for that pane, focused or not. A drag with no files is the
 * browser's. A drag with files is the app's wherever it is in the window, or
 * a drop that missed would navigate to the file.
 */

import { isModelPaneId, realId, type PaneId } from '../../../domain/ids';
import { TILED_PANE } from '../../../infra/dom/terminalDom';
import type { ContextView } from '../../contextView';
import type { KeyContext } from '../../selectors/keyboard';
import { paneTakesImages, type ImageUpload } from './imageUpload';

/** The attribute the stylesheet draws the drop target by (`styles/pane-layout.css`). */
export const DROP_TARGET_ATTRIBUTE = 'data-image-drop';

/** A tiled pane or a float; a sidebar's pane takes no drop. */
const DROP_SURFACE = `${TILED_PANE}, .float-container[data-pane-id]`;

export function setupImageDropListeners(keys: ContextView<KeyContext>, upload: ImageUpload) {
  let marked: Element | null = null;
  const mark = (element: Element | null) => {
    if (element === marked) return;
    marked?.removeAttribute(DROP_TARGET_ATTRIBUTE);
    element?.setAttribute(DROP_TARGET_ATTRIBUTE, '');
    marked = element;
  };

  const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true;

  const paneUnder = (target: EventTarget | null): { element: Element; id: PaneId } | null => {
    const element = target instanceof Element ? target.closest<HTMLElement>(DROP_SURFACE) : null;
    const paneId = element?.dataset.paneId;
    const id = realId(isModelPaneId(paneId) ? keys.get().throughMirror(paneId) : null);
    return element && id !== null && keys.get().enabled ? { element, id } : null;
  };

  const handleDragOver = (event: DragEvent) => {
    if (!event.dataTransfer || !carriesFiles(event)) return;
    event.preventDefault();
    const pane = paneUnder(event.target);
    const takes = pane !== null && paneTakesImages(keys.get(), pane.id);
    event.dataTransfer.dropEffect = takes ? 'copy' : 'none';
    mark(takes ? pane.element : null);
  };

  const handleDrop = (event: DragEvent) => {
    mark(null);
    if (!event.dataTransfer || !carriesFiles(event)) return;
    event.preventDefault();
    const pane = paneUnder(event.target);
    if (pane) upload.send(event.dataTransfer.files, pane.id, 'drop');
  };

  // Leaving an element for another one of the page names it; leaving the
  // window (or a drag the user cancelled) names none.
  const handleDragLeave = (event: DragEvent) => {
    if (event.relatedTarget === null) mark(null);
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') mark(null);
  };
  const unmark = () => mark(null);

  const listeners = {
    dragenter: handleDragOver,
    dragover: handleDragOver,
    dragleave: handleDragLeave,
    drop: handleDrop,
    dragend: unmark,
    keydown: handleKeyDown,
  } as const;
  const each = (apply: (type: string, listener: EventListener) => void) => {
    for (const [type, listener] of Object.entries(listeners))
      apply(type, listener as EventListener);
  };
  // Capture: an element that stops a drag event must not leave a file to the browser.
  each((type, listener) => window.addEventListener(type, listener, true));

  return () => {
    unmark();
    each((type, listener) => window.removeEventListener(type, listener, true));
  };
}
