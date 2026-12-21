import { describe, expect, it } from 'vitest';
import { maskShell } from './shell-mask.mjs';
import { shellTraps, workflowTraps } from './shell-traps.mjs';

const script = (...lines) => lines.join('\n');
const lines = (problems) => problems.map(([file, line]) => `${file}:${line}`);
const traps = (...source) => lines(shellTraps([{ file: 'x', source: script(...source) }]));

describe('an array that can be empty, under set -u', () => {
  it('is flagged when expanded bare, in every form bash 3.2 rejects', () => {
    expect(
      traps(
        'set -euo pipefail',
        'a=()',
        'run "${a[@]}"',
        'echo "${a[*]}"',
        'for each in "${a[@]#x}"; do :; done',
        'a=(${a[@]+"${a[@]:1}"})',
        'rest=("${a[@]:1}")',
        'mapfile -t list < f; run "${list[@]}"',
        'run "${never_assigned[@]}"',
      ),
    ).toEqual(['x:3', 'x:4', 'x:5', 'x:7', 'x:8', 'x:9']);
  });

  it('passes guarded, counted, or certainly filled', () => {
    expect(
      traps(
        'set -u',
        'a=()',
        'run ${a[@]+"${a[@]}"} "${a[@]-}" "${a[*]:-}"',
        // The keys of an empty array are no error to bash 3.2.
        'for i in "${!a[@]}"; do echo "${#a[@]}" "${a[0]}"; done',
        'LIST=(',
        "  one 'two'",
        ')',
        'cmd=("$bin")',
        'run "${LIST[@]}" "${cmd[@]}" "${BASH_SOURCE[@]}"',
      ),
    ).toEqual([]);
  });

  it('is not looked for without set -u, nor in text the shell does not expand', () => {
    expect(traps('set -e', 'a=()', 'run "${a[@]}"')).toEqual([]);
    expect(
      traps(
        'set -u',
        'a=()',
        '# run "${a[@]}"',
        "echo '${a[@]}'",
        "cat <<'EOF'",
        '${a[@]}',
        'EOF',
        'cat <<EOF',
        "it's ${a[@]}",
        'EOF',
      ),
    ).toEqual(['x:9']);
  });

  it('follows source: a library runs under its sourcer, an array may be filled elsewhere', () => {
    const files = [
      { file: 'bin/main', source: script('set -u', 'source "${0%/*}/_lib"', 'run "${CMD[@]}"') },
      { file: 'bin/_lib', source: script('CMD=("$bin")', 'extra=()', 'run "${extra[@]}"') },
    ];
    expect(lines(shellTraps(files))).toEqual(['bin/_lib:3']);
  });
});

describe('grep -q at the end of a pipe, under pipefail', () => {
  it('is flagged however it is spelled', () => {
    expect(
      traps(
        'set -o pipefail',
        'list | grep -q x',
        'list | LC_ALL=C grep -vqE "a|b"',
        'list |',
        '  grep x --quiet',
        'if ! list | base64 -d | egrep -iq x; then :; fi',
        'out="$(list | grep -q x)"',
      ),
    ).toEqual(['x:2', 'x:3', 'x:4', 'x:6', 'x:7']);
  });

  it('passes a grep that reads to the end, one with no pipe, and one without pipefail', () => {
    expect(
      traps(
        'set -euo pipefail',
        'list | grep x >/dev/null',
        'grep -q x <<<"$text" || grep -q y file',
        'echo "not a pipe: | grep -q x"',
        'list | grep -e -- x | wc -l',
      ),
    ).toEqual([]);
    expect(traps('set -eu', 'list | grep -q x')).toEqual([]);
  });

  it('holds a workflow run block to it when pipefail is on', () => {
    const workflow = script(
      '    steps:',
      '      - name: strict',
      '        run: |',
      '          set -euo pipefail',
      '          list | grep -q x',
      '      - name: bash',
      '        shell: bash',
      '        run: list | grep -q x',
      '      - name: default shell, no pipefail',
      '        run: list | grep -q x',
    );
    expect(lines(workflowTraps('w.yml', workflow))).toEqual(['w.yml:5', 'w.yml:8']);
  });
});

describe('prefix IFS= on a command with < <(...)', () => {
  it('flags simple commands whose prefix IFS= leaks into < <(...) on bash 3.2', () => {
    expect(
      traps(
        "IFS='|' read -r a b < <(cmd arg)",
        'IFS= read -r line < <(',
        '  cmd arg',
        ')',
        "LC_ALL=C IFS='|' read -r a b \\",
        '  < <(cmd)',
        "while IFS='|' read -r a b < <(cmd); do :; done",
      ),
    ).toEqual(['x:1', 'x:2', 'x:5', 'x:7']);
  });

  it('passes captured here-strings and while-done loops with < <(...)', () => {
    expect(
      traps(
        'out=$(cmd)',
        'IFS=\'|\' read -r a b <<<"$out"',
        'while IFS= read -r line; do echo "$line"; done < <(cmd)',
        "while IFS='|' read -r a b; do",
        '  echo "$a"',
        'done < <(cmd)',
        'echo "IFS=| read -r a < <(cmd)"',
      ),
    ).toEqual([]);
  });
});

describe('the mask', () => {
  it('says when it misread a script, and the check fails there', () => {
    expect(maskShell('echo "never closed').balanced).toBe(false);
    expect(traps("echo 'never closed")).toEqual(['x:1']);
  });

  it('keeps offsets and lines', () => {
    const source = script("a='x\ny' # c", 'cat <<EOF', 'text', 'EOF', 'echo "$(b "c")"');
    const { code, balanced } = maskShell(source);
    expect(balanced).toBe(true);
    expect(code.length).toBe(source.length);
    expect(code.split('\n').length).toBe(source.split('\n').length);
  });
});
