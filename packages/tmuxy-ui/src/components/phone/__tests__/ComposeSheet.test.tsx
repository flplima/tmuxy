import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ComposeSheet } from '../ComposeSheet';

function renderSheet(overrides?: {
  title?: string;
  onSend?: (text: string) => void;
  onClose?: () => void;
}) {
  const inputRef = createRef<HTMLTextAreaElement | null>();
  const onSend = overrides?.onSend ?? vi.fn();
  const onClose = overrides?.onClose ?? vi.fn();
  render(
    <ComposeSheet
      title={overrides?.title ?? 'Send to pane %0 - zsh'}
      inputRef={inputRef}
      onSend={onSend}
      onClose={onClose}
    />,
  );
  return { onSend, onClose };
}

describe('ComposeSheet', () => {
  it('places Send in the header bar, enables it once text is entered, and sends on click', () => {
    const { onSend, onClose } = renderSheet();

    const header = document.querySelector('.compose-sheet-header');
    const body = document.querySelector('.compose-sheet-body');
    const send = screen.getByRole('button', { name: 'Send' });
    const close = screen.getByRole('button', { name: 'Close' });
    const input = screen.getByRole('textbox', { name: 'Text to send' });

    expect(header?.contains(send)).toBe(true);
    expect(header?.contains(close)).toBe(true);
    expect(body?.contains(send)).toBe(false);
    expect(send).toBeDisabled();

    fireEvent.change(input, { target: { value: 'echo hello\necho world' } });
    expect(send).toBeEnabled();

    fireEvent.click(send);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith('echo hello\necho world');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores pointer drags started on header buttons while allowing drags on the bar itself', () => {
    const { onSend, onClose } = renderSheet();

    const bar = screen.getByTestId('compose-sheet-bar');
    const dialog = screen.getByRole('dialog');
    const close = screen.getByRole('button', { name: 'Close' });
    const send = screen.getByRole('button', { name: 'Send' });
    const input = screen.getByRole('textbox', { name: 'Text to send' });

    const setPointerCapture = vi.fn();
    bar.setPointerCapture = setPointerCapture;

    // Enable Send so pressing it exercises the active button path.
    fireEvent.change(input, { target: { value: 'draft text' } });

    // Pointer press on Send must not start a sheet drag.
    fireEvent.pointerDown(send, { pointerId: 1, clientY: 20 });
    fireEvent.pointerMove(bar, { pointerId: 1, clientY: 160 });
    expect(setPointerCapture).not.toHaveBeenCalled();
    expect(dialog.classList.contains('is-dragging')).toBe(false);
    expect(dialog.style.transform).toBe('');

    // Pointer press on Close must not start a sheet drag.
    fireEvent.pointerDown(close, { pointerId: 2, clientY: 20 });
    fireEvent.pointerMove(bar, { pointerId: 2, clientY: 160 });
    expect(setPointerCapture).not.toHaveBeenCalled();
    expect(dialog.classList.contains('is-dragging')).toBe(false);
    expect(dialog.style.transform).toBe('');

    // Pointer press on the bar outside buttons starts a pull.
    fireEvent.pointerDown(bar, { pointerId: 3, clientY: 20 });
    fireEvent.pointerMove(bar, { pointerId: 3, clientY: 120 });
    expect(setPointerCapture).toHaveBeenCalledWith(3);
    expect(dialog.classList.contains('is-dragging')).toBe(true);
    expect(dialog.style.transform).toBe('translateY(100px)');

    // Clean up module-level draft so later tests start empty.
    fireEvent.pointerCancel(bar, { pointerId: 3 });
    fireEvent.change(input, { target: { value: '' } });
    expect(onSend).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
