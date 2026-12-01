import { describe, expect, it } from 'vitest';
import { countBlindWaits, countRustTestSleeps, countShellSleeps } from './blind-waits.mjs';

describe('blind waits', () => {
  it('counts a fixed sleep, not a gesture beat or a poll interval', () => {
    expect(countBlindWaits('await delay(500);')).toBe(1);
    expect(countBlindWaits('await delay(30); // delay(900)')).toBe(0);
    expect(countBlindWaits('while (!ready()) { await delay(500); }')).toBe(0);
    for (const wait of ['waitUntil(', 'settled(', 'waitForCondition(page, ']) {
      const code = `await ${wait}async () => { await delay(500); return ready(); });`;
      expect(countBlindWaits(code), wait).toBe(0);
    }
  });

  it('counts a shell sleep in a script, a command string or an argv, not in a comment', () => {
    const planted = [
      "run(['sh', '-c', 'echo hi; sleep 2']);",
      "run(['pane', 'run', '--', 'sleep', '9']);",
      'sleep .5',
      'sleep "$delay"',
    ];
    for (const code of planted) expect(countShellSleeps(code), code).toBe(1);
    const fine = [
      '// sleep 2 here',
      ' * sleep 2',
      '# sleep 2',
      'await sleeper();',
      'a sleep, then',
    ];
    for (const code of fine) expect(countShellSleeps(code), code).toBe(0);
  });

  const sleeps = `
    std::thread::sleep(Duration::from_millis(1));
    tokio::time::sleep(POLL).await;
    sleep(POLL).await;
  `;

  it("counts the clock's sleeps in a Rust test file", () => {
    for (const file of [
      'packages/tmuxy-core/tests/a.rs',
      'packages/tmuxy-core/src/safe_git/tests.rs',
      'packages/tmuxy-server/src/sse/tests_order.rs',
      'packages/tmuxy-core/src/host/runtime_tests.rs',
    ]) {
      expect(countRustTestSleeps(file, sleeps), file).toBe(3);
    }
  });

  it('counts only the test module of a source file', () => {
    const source = `
      fn run() { std::thread::sleep(POLL); }
      #[cfg(test)]
      mod tests {
        fn wait() { if a { std::thread::sleep(POLL) } }
      }
      fn later() { std::thread::sleep(POLL); }
    `;
    expect(countRustTestSleeps('packages/tmuxy-core/src/ask.rs', source)).toBe(1);
  });

  it('leaves a method, a definition, a comment and a string alone', () => {
    const code = `
      host.sleep(backoff).await;
      fn sleep(&self) {}
      // thread::sleep(POLL)
      let s = "sleep(1)";
    `;
    expect(countRustTestSleeps('packages/tmuxy-core/tests/a.rs', code)).toBe(0);
  });
});
