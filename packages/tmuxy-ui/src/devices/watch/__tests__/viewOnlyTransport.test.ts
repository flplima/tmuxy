import { describe, expect, it, vi } from 'vitest';
import { backendCall } from '../../../domain/backendCalls';
import { viewOnly } from '../viewOnlyTransport';

describe('viewOnly', () => {
  it('answers what would change the session itself, and sends the server nothing', async () => {
    const server = vi.fn().mockResolvedValue('from the server');
    for (const call of [
      backendCall('run_tmux_command', { command: 'killp -t %1' }),
      backendCall('set_theme', { name: 'gruvbox' }),
      backendCall('detach_client', {}),
    ]) {
      await expect(viewOnly(server)(call)).resolves.toBeNull();
    }
    expect(server).not.toHaveBeenCalled();
  });

  it.each(['get_initial_state', 'set_client_size'] as const)(
    'asks for 80x24 with %s, whatever the app measured',
    async (cmd) => {
      const server = vi.fn().mockResolvedValue('from the server');
      const call = backendCall(cmd, { cols: 200, rows: 50 });
      await expect(viewOnly(server)(call)).resolves.toBe('from the server');
      expect(server.mock.calls[0][0]).toEqual({ cmd, args: { cols: 80, rows: 24 } });
    },
  );
});
