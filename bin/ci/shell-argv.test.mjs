import { describe, expect, it } from 'vitest';
import { shellWords, unguardedOperand, violations } from './shell-argv.mjs';

describe('the CLI shell argv check', () => {
  it('splits a line as a shell does, substitutions and quotes whole', () => {
    expect(shellWords(`"rename-window -t $(shquote "$w") $(operand "$1")" || x`)).toEqual([
      `"rename-window -t $(shquote "$w") $(operand "$1")"`,
      '||',
      'x',
    ]);
    expect(shellWords('display-message -p ${P:+-t "$P"} "#{a} b")')).toEqual([
      'display-message',
      '-p',
      '${P:+-t "$P"}',
      '"#{a} b"',
      ')',
    ]);
  });

  it('finds a value standing as the first operand with no -- before it', () => {
    expect(unguardedOperand(['rename-session', '-t', '"=$old"', '$(shquote "$new")'])).toBe(
      '$(shquote "$new")',
    );
    expect(unguardedOperand(['display-message', '-p', '"$fmt"'])).toBe('"$fmt"');
    expect(
      unguardedOperand([
        'display-message',
        '-p',
        '${target_args[@]+"${target_args[@]}"}',
        '"$fmt"',
      ]),
    ).toBe('"$fmt"');
    expect(unguardedOperand(['rename-session', '-t', 'x', '$(operand "$new")'])).toBeNull();
    expect(unguardedOperand(['display-message', '-p', '--', '"$fmt"'])).toBeNull();
    // A flag's own argument, a variable of options, a constant, a literal first.
    expect(unguardedOperand(['select-pane', '-t', '"$pane"'])).toBeNull();
    expect(unguardedOperand(['selectp', '"$dir_flag"', '-t', '"$p"'])).toBeNull();
    expect(unguardedOperand(['show-options', '-pv', '"$OPT_X"'])).toBeNull();
    expect(unguardedOperand(['set-option', '-p', '$OPT_X', '$(shquote "$v")'])).toBeNull();
  });

  it('reports what a script gets wrong, and nothing in comments or heredocs', () => {
    const script = [
      '# basename "$x" in a comment',
      'cat <<EOF',
      '_tmux rename-window "$name"',
      'EOF',
      'name="$(basename "$path")"',
      'dir="$(dirname -- "$path")"',
      '_run_safe "rename-window$CALLER_T $(shquote "$1")"',
      '_run_safe "rename-window$CALLER_T $(operand "$1")"',
      'out=$(_tmux_read display-message -p "$fmt" 2>/dev/null || true)',
    ].join('\n');
    expect(violations(script)).toEqual([
      '5: `basename` without `--`',
      '7: tmux `rename-window$CALLER_T` takes $(shquote "$1") as an operand with no `--`',
      '9: tmux `display-message` takes "$fmt" as an operand with no `--`',
    ]);
  });
});
