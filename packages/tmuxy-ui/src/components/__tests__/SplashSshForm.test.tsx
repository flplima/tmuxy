import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SplashSshForm } from '../SplashSshForm';
import type { SshForm } from '../../infra/splashWindow';

function mount(fingerprint: string | null) {
  const connect = vi.fn((_form: SshForm) => Promise.resolve({ fingerprint }));
  render(
    <SplashSshForm
      disabled={false}
      connect={connect}
      hosts={() => Promise.resolve([])}
      pickFile={() => Promise.resolve(null)}
    />,
  );
  fireEvent.change(screen.getByLabelText('Host'), { target: { value: 'me@box' } });
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  return connect;
}

describe('SplashSshForm', () => {
  it('offers to trust a host only by the fingerprint it shows', async () => {
    mount('ED25519 SHA256:abc');
    const ask = await screen.findByRole('alertdialog', { name: 'Trust this host?' });
    expect(ask.textContent).toContain('ED25519 SHA256:abc');
    expect(screen.getByRole('button', { name: 'Trust and connect' })).toBeTruthy();
  });

  it('a key that could not be read cannot be trusted from here, and says what to do instead', async () => {
    const connect = mount(null);
    const ask = await screen.findByRole('alertdialog', { name: 'Trust this host?' });
    expect(ask.textContent).toContain('tmuxy could not read it');
    expect(ask.textContent).toContain('Connect to it once with ssh in a terminal');
    expect(screen.queryByRole('button', { name: 'Trust and connect' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(connect).toHaveBeenCalledTimes(1);
  });
});
