import React, { useCallback, useEffect } from 'react';
import { Tooltip } from './Tooltip';
import './Modal.css';

/** `.modal-header`'s height (Modal.css), for a caller that sizes the box around it. */
export const MODAL_HEADER_HEIGHT = 28;

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  width?: number;
  className?: string;
  /** Its place among the floats open over the tab, lowest first: lifts it on the float rung. */
  stack?: number;
  containerStyle?: React.CSSProperties;
  backdrop?: 'dim' | 'blur' | 'none';
  hideHeader?: boolean;
  /** Whether it can be dismissed at all: false drops the close button, and a click on the backdrop does nothing. */
  closable?: boolean;
  /** Its box, for a caller that moves it (a float's motions, FloatPane.tsx). */
  containerRef?: React.Ref<HTMLDivElement>;
  /** On its way off the screen: drawn, but out of reach of the pointer, the keyboard and the focus. */
  inert?: boolean;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  width,
  className,
  stack = 0,
  containerStyle,
  backdrop = 'dim',
  hideHeader = false,
  closable = true,
  containerRef,
  inert = false,
}: ModalProps) {
  const handleBackdropClick = useCallback(() => {
    if (closable) onClose();
  }, [closable, onClose]);

  // A caller that places the box itself (a float, a drawer) passes
  // `containerStyle`; every other modal is a dialog, centred in the viewport.
  const centered = containerStyle === undefined;

  // Escape dismisses a dialog wherever the focus is. The keyboard actor
  // listens on the window too, in the bubble phase, and would type the key
  // into the pane behind the dialog; capturing first keeps it out of there.
  // A float's Escape is its program's.
  useEffect(() => {
    if (!open || !centered || !closable) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', dismiss, true);
    return () => window.removeEventListener('keydown', dismiss, true);
  }, [open, centered, closable, onClose]);

  if (!open) return null;

  const backdropClass =
    backdrop === 'blur'
      ? 'modal-backdrop modal-backdrop-blur'
      : backdrop === 'none'
        ? 'modal-backdrop modal-backdrop-none'
        : 'modal-backdrop';

  const showHeader = !hideHeader && title !== undefined;

  // Rendered in place, not portaled: a float's overlay is positioned against
  // the pane container, which keeps its backdrop over the tab's content only.
  // A dialog's is fixed to the viewport (`.modal-overlay-centered`).
  return (
    <div
      className={`modal-overlay${centered ? ' modal-overlay-centered' : ''}${className ? ` ${className}` : ''}`}
      style={{ '--float-stack': stack } as React.CSSProperties}
      inert={inert}
    >
      <div className={backdropClass} onClick={handleBackdropClick} />
      <div
        ref={containerRef}
        className="modal-container"
        style={{ ...containerStyle, ...(width ? { width } : undefined) }}
      >
        {showHeader && (
          <div className="modal-header">
            <span className="modal-title">{title}</span>
            {closable && (
              <Tooltip label="Close">
                <button className="modal-close" onClick={onClose} aria-label="Close">
                  ×
                </button>
              </Tooltip>
            )}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
