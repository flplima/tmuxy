import type { WidgetDefinition } from '../registry';
import { actionItem, type AppMenuSpec } from '../../menus/specs/actions';
import { PreviewWidgetLoader } from './PreviewWidgetLoader';
import { parsePreviewLines, type PageMethod } from '../../../domain/preview';
import type { PaneId } from '../../../domain/ids';

/**  nf-fa-file_text_o — a document. */
const DOCUMENT_ICON = '';

/**
 * A page's methods that get an entry: one with a title and no argument the
 * caller must give. A method that needs arguments has no entry, as nothing
 * asks for them yet.
 */
export function titledMethods(methods: readonly PageMethod[]): PageMethod[] {
  return methods.filter((m) => m.title && m.args.every((arg) => arg.optional));
}

function methodItems(methods: readonly PageMethod[], paneId: PaneId): AppMenuSpec {
  return titledMethods(methods).map((m) =>
    actionItem(null, 'core.preview.call', {
      target: { paneId },
      args: { method: m.name },
      id: `preview-call:${m.name}`,
      label: m.title ?? m.name,
    }),
  );
}

export const previewWidget: WidgetDefinition = {
  component: PreviewWidgetLoader,
  icon: DOCUMENT_ICON,
  selectTitle: (_context, _paneId, lines) => parsePreviewLines(lines).file || undefined,
  selectMenuItems: (context, paneId) => [
    ...methodItems(context.previewMethods[paneId] ?? [], paneId),
    actionItem(null, 'core.preview.close', {
      target: { paneId },
      data: { 'widget-action': 'preview-close' },
    }),
  ],
};
