import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { actionManifest, bindingsFromConf } from '../manifest';

const ASSETS = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../tmuxy-core/assets');
const MANIFEST = resolve(ASSETS, 'ui-actions.json');

/** The bindings tmuxy ships: the essentials (their aliases) and the defaults. */
const defaults = () =>
  bindingsFromConf(
    ['tmuxy.essentials.conf', 'tmuxy.defaults.conf'].map((f) =>
      readFileSync(resolve(ASSETS, f), 'utf8'),
    ),
  );

describe('the action manifest', () => {
  // The CLI and the policy check read the registry from this file. Rewrite
  // it with `UPDATE_GENERATED=1 npx vitest run src/domain/actions`.
  it('is current with the registry', () => {
    const fresh = `${JSON.stringify(actionManifest(defaults()), null, 2)}\n`;
    if (process.env.UPDATE_GENERATED === '1') writeFileSync(MANIFEST, fresh);
    expect(readFileSync(MANIFEST, 'utf8')).toBe(fresh);
  });

  it('names each action’s key out of the box, tmux’s or the client’s', () => {
    const byId = new Map(actionManifest(defaults()).actions.map((a) => [a.id, a]));
    expect(byId.get('core.pane.split-below')?.key).toBe('prefix -');
    expect(byId.get('core.tab.new')?.key).toBe('prefix c');
    expect(byId.get('core.pane.close')?.key).toBe('pane x');
    // A binding through a command-alias, spelled out as tmux runs it.
    expect(byId.get('core.tab.stack-toggle')?.key).toBe('pane S');
    expect(byId.get('core.sidebar.left.toggle')?.key).toBe('app prefix s');
    expect(byId.get('core.overview.toggle')?.key).toBe('app ctrl+0');
    expect(byId.get('core.session.new')?.key).toBeUndefined();
  });

  it('marks input actions so the CLI refuses them before talking to tmux', () => {
    const byId = new Map(actionManifest(defaults()).actions.map((a) => [a.id, a]));
    for (const id of [
      'core.send-ask.toggle',
      'core.pane.paste',
      'core.pane.clear',
      'core.preview.call',
      'core.preview.close',
    ]) {
      expect(byId.get(id)?.input, id).toBe(true);
    }
    expect(byId.get('core.overview.toggle')?.input).toBeUndefined();
  });

  it('reads a binding’s flags, quoting and table', () => {
    const kb = bindingsFromConf([
      "set -s command-alias[1] 'my-split=split-window -h'",
      'bind -r H resize-pane -L 5',
      "bind '\"' split-window -v",
      'bind -n C-h my-split',
      'bind-key -T pane x kill-pane',
      '# bind q nothing',
    ]);
    expect(kb.prefix_bindings).toEqual([
      { key: 'H', command: 'resize-pane -L 5', description: '', repeat: true },
      { key: '"', command: 'split-window -v', description: '' },
    ]);
    expect(kb.root_bindings).toEqual([{ key: 'C-h', command: 'split-window -h', description: '' }]);
    expect(kb.tables.pane).toEqual([{ key: 'x', command: 'kill-pane', description: '' }]);
  });
});
