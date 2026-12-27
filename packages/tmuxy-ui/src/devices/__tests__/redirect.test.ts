import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const SCRIPT = readFileSync(path.resolve(__dirname, '../../../public/device-redirect.js'), 'utf8');
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) Version/26.5 Safari/604.1';
const SILK = 'Mozilla/5.0 (X11; Linux aarch64) Chrome/80.0 Silk/80.5 Safari/537.36';

/** Where a browser opening the app at `search` is sent; null when it stays. */
function sentTo(search: string, userAgent: string, webSocket: boolean): string | null {
  let target: string | null = null;
  const location = { search, replace: (url: string) => (target = url) };
  runInNewContext(SCRIPT, {
    window: { location },
    navigator: { userAgent },
    ...(webSocket ? { WebSocket: class {} } : {}),
  });
  return target;
}

describe('device-redirect.js', () => {
  it.each([
    ['?device=ereader&session=a', SILK, true, '/ereader.html?device=ereader&session=a'],
    ['?session=a&device=watch', SILK, true, '/watch.html?session=a&device=watch'],
    ['?session=a', IPHONE, false, '/watch.html?session=a'],
    ['', IPHONE, true, null],
    ['', SILK, true, null],
    ['?device=', IPHONE, false, null],
    ['?device=app', IPHONE, false, null],
    ['?mydevice=watch', SILK, true, null],
  ])('%s from %s (WebSocket: %s) goes to %s', (search, userAgent, webSocket, target) => {
    expect(sentTo(search, userAgent, webSocket)).toBe(target);
  });
});
