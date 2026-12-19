import { render, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HostSegment, SessionSegment, type StatusScope } from '../StatusBuiltins';
import { Terminal } from '../../terminal/Terminal';
import { pid } from '../../../test/wire';
import type { ItemAttrs } from '../../bars/BarItem';

const ATTRS: ItemAttrs = { 'data-item': 'core.status.host', 'data-area': 'status.right' };

function scope(overrides: Partial<StatusScope> = {}): StatusScope {
  return {
    mode: null,
    hints: null,
    statusMessage: null,
    hostname: 'workstation',
    sessionName: 'dev',
    ...overrides,
  };
}

describe('status bar switcher controls accessibility', () => {
  it('renders host and session as real buttons when the switcher is available', () => {
    const onSwitcher = vi.fn();
    const { container } = render(
      <>
        <HostSegment attrs={ATTRS} scope={scope({ onSwitcher })} />
        <SessionSegment
          attrs={{ ...ATTRS, 'data-item': 'core.status.session' }}
          scope={scope({ onSwitcher })}
        />
      </>,
    );

    const host = container.querySelector('.statusline-host')!;
    const session = container.querySelector('.statusline-session')!;
    expect(host.tagName).toBe('BUTTON');
    expect(host.getAttribute('type')).toBe('button');
    expect(host.getAttribute('aria-haspopup')).toBe('menu');
    expect(host.getAttribute('aria-label')).toContain('workstation');

    expect(session.tagName).toBe('BUTTON');
    expect(session.getAttribute('type')).toBe('button');
    expect(session.getAttribute('aria-haspopup')).toBe('menu');
    expect(session.getAttribute('aria-label')).toContain('[dev]');

    fireEvent.click(host);
    fireEvent.click(session);
    expect(onSwitcher).toHaveBeenCalledTimes(2);
    expect(onSwitcher).toHaveBeenNthCalledWith(1, host);
    expect(onSwitcher).toHaveBeenNthCalledWith(2, session);
  });

  it('keeps host and session as plain spans when no switcher handler is provided', () => {
    const { container } = render(
      <>
        <HostSegment attrs={ATTRS} scope={scope()} />
        <SessionSegment attrs={ATTRS} scope={scope()} />
      </>,
    );

    expect(container.querySelector('.statusline-host')?.tagName).toBe('SPAN');
    expect(container.querySelector('.statusline-session')?.tagName).toBe('SPAN');
  });
});

describe('terminal log region accessible name', () => {
  it('labels the terminal log region with its pane id when present', () => {
    const { getByTestId, rerender } = render(<Terminal content={[]} paneId={pid('%3')} />);
    const log = getByTestId('terminal');
    expect(log).toHaveAttribute('role', 'log');
    expect(log).toHaveAttribute('aria-live', 'off');
    expect(log).toHaveAttribute('aria-label', 'Terminal output, pane %3');

    rerender(<Terminal content={[]} />);
    expect(getByTestId('terminal')).toHaveAttribute('aria-label', 'Terminal output');
  });
});
