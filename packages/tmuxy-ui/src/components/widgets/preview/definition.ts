import type { WidgetDefinition } from '../registry';
import { actionItem } from '../../menus/specs/actions';
import { PreviewWidgetLoader } from './PreviewWidgetLoader';
import { parsePreviewLines } from '../../../domain/preview';

/**  nf-fa-file_text_o — a document. */
const DOCUMENT_ICON = '';

export const previewWidget: WidgetDefinition = {
  component: PreviewWidgetLoader,
  icon: DOCUMENT_ICON,
  selectTitle: (_context, _paneId, lines) => parsePreviewLines(lines).file || undefined,
  selectMenuItems: (_context, paneId) => [
    actionItem(null, 'core.preview.close', {
      target: { paneId },
      data: { 'widget-action': 'preview-close' },
    }),
  ],
};
