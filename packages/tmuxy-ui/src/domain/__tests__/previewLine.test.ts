import { describe, expect, it } from 'vitest';
import { TmuxOp, toTmuxCommand } from '../commands';
import { PREVIEW_LINE_MAX_BYTES } from '../commandHelpers';
import { pid } from '../../test/wire';

describe('previewLine bounds', () => {
  it('refuses a preview line over the 16 KiB ASCII limit', () => {
    const overAscii = JSON.stringify({ input: 'note', value: 'x'.repeat(PREVIEW_LINE_MAX_BYTES) });
    expect(toTmuxCommand(TmuxOp.SendPreviewLine({ paneId: pid('%2'), json: overAscii }))).toBe('');
    // Within 16 KiB in UTF-16, but past it once non-ASCII chars escape to \uXXXX.
    const overEscaped = JSON.stringify({
      input: 'note',
      value: 'é'.repeat(PREVIEW_LINE_MAX_BYTES / 4),
    });
    expect(toTmuxCommand(TmuxOp.SendPreviewLine({ paneId: pid('%2'), json: overEscaped }))).toBe(
      '',
    );
  });
});
