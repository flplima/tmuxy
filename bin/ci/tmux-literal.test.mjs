import { describe, expect, it } from 'vitest';
import { findTmuxLiteralViolations } from './tmux-literal.mjs';

describe('tmux-literal policy check', () => {
  it('flags raw -c, -n, -s interpolation in format! and argv lists', () => {
    const bad = [
      'fn f(cwd: &str, name: &str, sess: &str) {',
      '  let a = format!("splitw -c {cwd}");',
      '  let b = format!("breakp -n {}", name);',
      '  let c = format!("new-session -s {sess}");',
      '  let d = vec!["splitw", "-c", cwd];',
      '  let e = [own("-n"), name.to_string()];',
      '}',
    ].join('\n');
    expect(findTmuxLiteralViolations(bad)).toEqual([
      '2: raw format! interpolation after -c/-n/-s (use TmuxLiteral)',
      '3: raw format! interpolation after -c/-n/-s (use TmuxLiteral)',
      '4: raw format! interpolation after -c/-n/-s (use TmuxLiteral)',
      '5: raw value `cwd` after -c/-n/-s (wrap in Word::Value or TmuxLiteral)',
      '6: raw value `name.to_string()` after -c/-n/-s (wrap in Word::Value or TmuxLiteral)',
    ]);
  });

  it('allows Word::Value, TmuxLiteral, comments, and cfg(test) blocks', () => {
    const good = [
      '// format!("splitw -c {cwd}") in a comment',
      'fn g(cwd: &str, name: &str) {',
      '  split.extend([own("-c"), value(cwd)]);',
      '  breakp.extend([own("-n"), TmuxLiteral::new(name).for_format_argv()]);',
      '}',
      '#[cfg(test)]',
      'mod tests {',
      '  fn t() { let _ = format!("splitw -c {x}"); }',
      '}',
    ].join('\n');
    expect(findTmuxLiteralViolations(good)).toEqual([]);
  });
});
