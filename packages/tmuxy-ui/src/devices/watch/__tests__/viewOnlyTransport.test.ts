import { describe, expect, it, vi } from 'vitest';
import { backendCall } from '../../../domain/backendCalls';
import { viewOnly } from '../viewOnlyTransport';

describe('viewOnly', () => {
  it('answers what would change the session itself, and sends the server nothing', async () => {
    const server = vi.fn().mockResolvedValue('from the server');
    for (const call of [
      backendCall('run_tmux_command', { command: 'killp -t %1' }),
      backendCall('set_client_size', { cols: 20, rows: 5 }),
      backendCall('set_theme', { name: 'gruvbox' }),
      backendCall('detach_client', {}),
    ]) {
      await expect(viewOnly(server)(call)).resolves.toBeNull();
    }
    expect(server).not.toHaveBeenCalled();
  });

  it('reads the state without reporting a viewport', async () => {
    const server = vi.fn().mockResolvedValue('from the server');
    const call = backendCall('get_initial_state', { cols: 20, rows: 5 });
    await expect(viewOnly(server)(call)).resolves.toBe('from the server');
    expect(server.mock.calls[0][0]).toEqual({ cmd: 'get_initial_state', args: {} });
  });
});
