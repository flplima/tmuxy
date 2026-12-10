import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within, userEvent } from 'storybook/test';
import { ConnectionOverlay, ConnectionPlaceholder } from './ConnectionOverlay';

const log = [
  {
    timestamp: 1_700_000_000_000,
    kind: 'command' as const,
    message: 'get_initial_state cols=120 rows=40',
  },
  { timestamp: 1_700_000_000_400, kind: 'error' as const, message: 'SSE closed: server stopped' },
];

/** A stand-in for the last frame of the pane grid, to blur under the overlay. */
function Snapshot() {
  return (
    <div
      style={{
        position: 'absolute',
        inset: '0 12px 4px',
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: 4,
        fontFamily: 'var(--font-mono)',
        color: 'var(--text-primary)',
      }}
    >
      {['❯ cargo watch -x run', '❯ npm test'].map((line) => (
        <div
          key={line}
          style={{ outline: '1px solid #3d3d3d', background: '#000', padding: '24px 8px' }}
        >
          {line}
        </div>
      ))}
    </div>
  );
}

/**
 * The app around the overlay: a tab strip, the pane area (the last snapshot
 * behind a fatal or a detach, the placeholder on first load) and the status
 * line, as App.tsx mounts them.
 */
const meta: Meta<typeof ConnectionOverlay> = {
  title: 'Components/ConnectionOverlay',
  component: ConnectionOverlay,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story, { args }) => (
      <div style={{ display: 'flex', flexDirection: 'column', height: 480 }}>
        <button type="button" data-testid="story-tab-strip" style={{ height: 36 }}>
          main
        </button>
        <div
          className="pane-container"
          style={{ position: 'relative', flex: 1, background: '#000' }}
        >
          {args.mode === 'connecting' ? <ConnectionPlaceholder /> : <Snapshot />}
        </div>
        <div data-testid="story-status-line" style={{ height: 24 }} />
        <Story />
      </div>
    ),
  ],
  args: { error: null, fatalError: null, log, onRetry: () => {} },
};
export default meta;
type Story = StoryObj<typeof ConnectionOverlay>;

export const Connecting: Story = {
  args: { mode: 'connecting' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const overlay = canvas.getByTestId('loading-display');
    expect(overlay).toHaveAttribute('data-mode', 'connecting');
    expect(canvasElement.querySelector('.connection-placeholder')).not.toBeNull();
    // Over the whole app: the tab strip and the status line are under it, and
    // a click on either lands on the overlay.
    for (const id of ['story-tab-strip', 'story-status-line']) {
      const box = canvas.getByTestId(id).getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      expect({ id, covered: overlay.contains(hit) }).toEqual({ id, covered: true });
    }
    expect(canvas.getByText('Connecting…')).toBeVisible();
    expect(canvas.queryByTestId('status-log')).toBeNull();
    expect(canvas.queryByText('Details')).toBeNull();
  },
};

export const Fatal: Story = {
  args: { mode: 'fatal', fatalError: 'tmux server exited (control mode closed)' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('fatal-display')).toHaveAttribute('data-mode', 'fatal');
    expect(canvas.getByText('tmux server exited (control mode closed)')).toBeVisible();
    expect(canvas.getByRole('button', { name: 'Retry' })).toBeVisible();
    const details = canvasElement.querySelector('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    await userEvent.click(canvas.getByText('Details'));
    expect(details.open).toBe(true);
    expect(canvas.getByTestId('status-log')).toHaveTextContent('SSE closed: server stopped');
  },
};

export const SessionEnded: Story = {
  args: { mode: 'detached', sessionEnded: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByTestId('loading-display')).toHaveAttribute('data-mode', 'detached');
    expect(canvas.getByText('The session ended.')).toBeVisible();
    expect(canvas.getByText('Start a new one, or pick another.')).toBeVisible();
    expect(canvas.queryByText(/tmux is still running/)).toBeNull();
  },
};
