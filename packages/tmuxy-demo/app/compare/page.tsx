/**
 * tmuxy.sh/compare: tmuxy next to tmux, cmux, herdr, zellij and Rex.
 *
 * A cell links to the page that backs it: the tool's own docs, README or
 * LICENSE. One without a link is common knowledge about the tool, or says
 * that its docs don't cover it. tmuxy's column describes its latest release.
 */

import type { Metadata } from 'next';

const TITLE = 'tmuxy vs tmux, cmux, herdr, zellij and Rex: a tmux GUI compared';
const DESCRIPTION =
  'How tmuxy, a GUI for the tmux you already run, differs from tmux, cmux, herdr, zellij and Rex, and when to pick one of them instead.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  openGraph: {
    type: 'website',
    url: '/compare',
    title: TITLE,
    description: DESCRIPTION,
    siteName: 'tmuxy',
    images: ['/og-image.png'],
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
    images: ['/og-image.png'],
  },
};

const CHECKED_ON = '2026-12-23';
const TMUXY_RELEASE = 'v0.1.16';
const GUIDES = '/guides';
const ISSUES = 'https://github.com/flplima/tmuxy/issues/new';

const SRC = {
  tmuxReadme: 'https://github.com/tmux/tmux/blob/master/README',
  tmuxLicense: 'https://github.com/tmux/tmux/blob/master/COPYING',
  cmuxReadme: 'https://github.com/manaflow-ai/cmux#session-restore',
  cmuxFaq: 'https://github.com/manaflow-ai/cmux#faq',
  cmuxTui: 'https://cmux.com/docs/tui',
  cmuxSsh: 'https://cmux.com/docs/ssh',
  cmuxConfig: 'https://cmux.com/docs/configuration',
  cmuxStatus: 'https://github.com/manaflow-ai/cmux/blob/main/docs/program-status.md',
  cmuxLicense: 'https://github.com/manaflow-ai/cmux/blob/main/LICENSE',
  herdrApp: 'https://herdr.dev/',
  herdrReadme: 'https://github.com/herdrdev/herdr#readme',
  herdrDownload: 'https://herdr.dev/download/',
  herdrMobile: 'https://herdr.dev/mobile/',
  herdrMachines: 'https://herdr.dev/tui/docs/connecting-machines/',
  herdrConfig: 'https://herdr.dev/tui/docs/configuration/',
  herdrAgents: 'https://herdr.dev/tui/docs/agents/',
  herdrLicense: 'https://github.com/herdrdev/herdr/blob/master/LICENSE',
  zellijReadme: 'https://github.com/zellij-org/zellij#readme',
  zellijInstall: 'https://zellij.dev/documentation/installation.html',
  zellijWeb: 'https://zellij.dev/tutorials/web-client/',
  zellijResurrect: 'https://zellij.dev/documentation/session-resurrection.html',
  zellijConfig: 'https://zellij.dev/documentation/configuration.html',
  zellijChangelog: 'https://github.com/zellij-org/zellij/blob/main/CHANGELOG.md',
  zellijLicense: 'https://github.com/zellij-org/zellij/blob/main/LICENSE.md',
  rexWhat: 'https://www.superlogical.com/rex/docs/what-is-rex',
  rexInstall: 'https://www.superlogical.com/rex/docs/installation',
  rexRemote: 'https://www.superlogical.com/rex/docs/linux/remote-access',
  rexConfig: 'https://www.superlogical.com/rex/docs/customize/config',
  rexStatus: 'https://www.superlogical.com/rex/docs/build/program-status',
  rexChangelog: 'https://www.superlogical.com/rex/changelog',
  tmuxyRemote: `${GUIDES}/remote-access`,
  tmuxyDesktop: `${GUIDES}/desktop-or-web`,
  tmuxyAgents: `${GUIDES}/ai-agents`,
  tmuxyPreviews: `${GUIDES}/rich-rendering-and-previews`,
  tmuxyFromTmux: `${GUIDES}/coming-from-tmux`,
  tmuxyLicense: 'https://github.com/flplima/tmuxy/blob/main/LICENSE',
} as const;

/** One table cell: plain text, and the page that backs it. */
interface Cell {
  text: string;
  src?: string;
}

const TOOLS = ['tmux', 'tmuxy', 'cmux', 'herdr', 'zellij', 'Rex'] as const;

const ROWS: { label: string; cells: Cell[] }[] = [
  {
    label: 'what holds your sessions',
    cells: [
      { text: 'The tmux server.' },
      {
        text: "A tmux server, on tmuxy's own socket unless you point it at yours.",
        src: SRC.tmuxyFromTmux,
      },
      {
        text: 'The app. A tmux server if you opt in with `cmux local-tmux`.',
        src: SRC.cmuxReadme,
      },
      {
        text: 'The herdr server (TUI) or herdr-core (desktop app).',
        src: SRC.herdrApp,
      },
      { text: 'The zellij server.' },
      { text: 'The Rex server.', src: SRC.rexWhat },
    ],
  },
  {
    label: 'running programs when the app quits',
    cells: [
      { text: 'Keep running after you detach.' },
      {
        text: 'Keep running in tmux. The app reattaches when it comes back.',
        src: SRC.tmuxyFromTmux,
      },
      {
        text: 'They end. Layout, folders and scrollback come back on relaunch. `cmux local-tmux` keeps them running.',
        src: SRC.cmuxReadme,
      },
      {
        text: 'Keep running in the herdr server or herdr-core.',
        src: SRC.herdrReadme,
      },
      {
        text: "Keep running after you detach. After a quit or crash it can restore the layout and rerun each pane's command.",
        src: SRC.zellijResurrect,
      },
      { text: 'Keep running on the Rex server.', src: SRC.rexWhat },
    ],
  },
  {
    label: 'where it runs',
    cells: [
      {
        text: 'In a terminal, on Linux, macOS, the BSDs and Solaris.',
        src: SRC.tmuxReadme,
      },
      {
        text: 'Desktop app on macOS and Linux. Any browser through `tmuxy server`, phones included (experimental). No Windows build.',
        src: SRC.tmuxyDesktop,
      },
      {
        text: 'macOS app. cmux TUI on macOS, Linux and Windows. iOS app in beta.',
        src: SRC.cmuxTui,
      },
      {
        text: 'Desktop app on macOS, Linux and Windows. TUI in a terminal. iPhone, iPad and Android apps.',
        src: SRC.herdrDownload,
      },
      {
        text: 'Linux, macOS and Windows, in a terminal or its own window. Any browser through its web client.',
        src: SRC.zellijInstall,
      },
      {
        text: 'Mac and iOS apps, a Windows app in beta. Servers on Linux, FreeBSD and Windows. No Linux app yet.',
        src: SRC.rexInstall,
      },
    ],
  },
  {
    label: 'what a remote machine needs',
    cells: [
      { text: 'tmux, and you SSH in.' },
      {
        text: 'For the desktop app, SSH and tmux 3.2 or newer, nothing else. For a browser, `tmuxy server` running there.',
        src: SRC.tmuxyRemote,
      },
      {
        text: 'SSH. cmux uploads its own helper, `cmuxd-remote`, on the first connect.',
        src: SRC.cmuxSsh,
      },
      {
        text: 'herdr (or herdr-core) on that machine. Setup can install it over SSH.',
        src: SRC.herdrMachines,
      },
      {
        text: 'zellij on that machine, reached over SSH or its web client.',
        src: SRC.zellijWeb,
      },
      {
        text: 'A Rex server, reached over SSH or Tailscale.',
        src: SRC.rexRemote,
      },
    ],
  },
  {
    label: 'config',
    cells: [
      { text: '`~/.tmux.conf`' },
      {
        text: '`tmuxy.conf`, in tmux syntax. Your `~/.tmux.conf` is off by default: `tmuxy config use-tmux-conf on`.',
        src: SRC.tmuxyFromTmux,
      },
      { text: 'Your Ghostty config, plus `cmux.json`.', src: SRC.cmuxConfig },
      {
        text: 'TOML for the TUI. JSON files and JavaScript mods for the app.',
        src: SRC.herdrConfig,
      },
      { text: 'KDL.', src: SRC.zellijConfig },
      { text: 'Lua, in `init.lua`.', src: SRC.rexConfig },
    ],
  },
  {
    label: "how it learns an agent's state",
    cells: [
      { text: 'Not built in.' },
      {
        text: 'Hooks from `tmuxy agent install` (Claude Code, Codex, Antigravity), a program reporting OSC 7501, or `tmuxy pane state`.',
        src: SRC.tmuxyAgents,
      },
      {
        text: 'Agent hooks, `cmux notify`, notification sequences (OSC 9, 99, 777) and OSC 7501.',
        src: SRC.cmuxStatus,
      },
      {
        text: 'The TUI reads the screen of agents it knows, or their integration. The app reads OSC 7501.',
        src: SRC.herdrAgents,
      },
      {
        text: 'OSC 7501 and notification sequences, in an inbox across sessions.',
        src: SRC.zellijChangelog,
      },
      { text: 'OSC 7501, the Program Status Protocol.', src: SRC.rexStatus },
    ],
  },
  {
    label: 'panes that are not terminals',
    cells: [
      { text: 'None.' },
      {
        text: 'Live previews of .md and .html files (`tmuxy open`), and plugins can open other types. Inline images in terminal panes.',
        src: SRC.tmuxyPreviews,
      },
      { text: 'A browser pane that agents can drive.', src: SRC.cmuxFaq },
      { text: 'Not documented.' },
      {
        text: 'Plugin panes, written in anything that compiles to WebAssembly.',
        src: SRC.zellijReadme,
      },
      {
        text: 'In the 1.1 preview: a file browser, a file viewer and custom blocks, drawn as terminal text.',
        src: SRC.rexChangelog,
      },
    ],
  },
  {
    label: 'license',
    cells: [
      { text: 'ISC', src: SRC.tmuxLicense },
      { text: 'MIT', src: SRC.tmuxyLicense },
      {
        text: 'GPL-3.0-or-later. Its server parts are BUSL-1.1.',
        src: SRC.cmuxLicense,
      },
      { text: 'Apache-2.0', src: SRC.herdrLicense },
      { text: 'MIT', src: SRC.zellijLicense },
      { text: 'Not stated in its docs.' },
    ],
  },
];

const ALTERNATIVES: { tool: string; text: string; src: string }[] = [
  {
    tool: 'tmux',
    text: 'You live in a terminal and want nothing between you and tmux. It runs anywhere a terminal does, the BSDs and Solaris included.',
    src: SRC.tmuxReadme,
  },
  {
    tool: 'cmux',
    text: 'You are on a Mac and want a native app built on Ghostty, with a browser pane your agents can click through.',
    src: SRC.cmuxFaq,
  },
  {
    tool: 'herdr',
    text: 'You want apps on Windows and on phones today, or a TUI that knows the state of common agents by reading their screens, with no hooks to set up.',
    src: SRC.herdrAgents,
  },
  {
    tool: 'zellij',
    text: 'You want one tool that runs in your terminal on Windows too, with layouts in plain files, WebAssembly plugins and a web client of its own.',
    src: SRC.zellijReadme,
  },
  {
    tool: 'Rex',
    text: 'You want native Mac and iOS apps, config in Lua, and a server that brings every session back after a reboot.',
    src: SRC.rexWhat,
  },
];

const COMING_FROM: { tool: string; page: string }[] = [
  { tool: 'tmux', page: 'coming-from-tmux' },
  { tool: 'herdr', page: 'coming-from-herdr' },
  { tool: 'zellij', page: 'coming-from-zellij' },
  { tool: 'Rex', page: 'coming-from-rex' },
];

const muted = { color: 'var(--text-muted, #8a8a8a)' };
const secondary = { color: 'var(--text-secondary, #c8c8c8)' };
const heading = { color: 'var(--accent-green, #8ec07c)' };
const border = '1px solid var(--border-primary, #333)';
// The row labels stay in view while the table scrolls sideways.
const stickyCol = {
  width: '8rem',
  background: 'var(--page-bg, #111111)',
  boxShadow: 'inset -1px 0 0 var(--border-primary, #333)',
  zIndex: 1,
};

function Code({ children }: { children: React.ReactNode }) {
  return <code style={{ color: 'var(--text-primary, #e5e5e5)', fontWeight: 600 }}>{children}</code>;
}

/** Text with `code` spans. */
function Rich({ text }: { text: string }) {
  return <>{text.split('`').map((part, i) => (i % 2 ? <Code key={i}>{part}</Code> : part))}</>;
}

function Ext({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="landing-github-link underline"
      style={{ color: 'var(--text-primary, #e5e5e5)' }}
    >
      {children}
    </a>
  );
}

export default function Compare() {
  return (
    <main
      className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-10 px-4 py-10"
      style={{ ...secondary, lineHeight: 1.7, fontSize: '0.95rem' }}
    >
      <header className="flex flex-col gap-3">
        <p className="text-sm" style={muted}>
          <a href="/" className="landing-github-link underline">
            tmuxy
          </a>{' '}
          / compare
        </p>
        <h1 className="text-3xl font-bold" style={heading}>
          tmuxy next to tmux, cmux, herdr, zellij and Rex
        </h1>
        <p>
          tmuxy is a GUI for the tmux you already run. Here is how it differs from five tools near
          it, and when one of them is the better pick.
        </p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold" style={heading}>
          side by side
        </h2>
        <div
          className="w-full overflow-x-auto rounded"
          style={{ border }}
          role="region"
          aria-label="Comparison table"
          tabIndex={0}
        >
          <table className="w-full border-collapse text-left text-sm" style={{ minWidth: '60rem' }}>
            <thead>
              <tr>
                <th className="sticky left-0 p-3" scope="col" style={stickyCol}>
                  <span className="sr-only">What</span>
                </th>
                {TOOLS.map((tool) => (
                  <th
                    key={tool}
                    scope="col"
                    className="p-3 font-bold"
                    style={{
                      borderLeft: border,
                      color: tool === 'tmuxy' ? heading.color : 'var(--text-primary, #e5e5e5)',
                    }}
                  >
                    {tool}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.label} style={{ borderTop: border }}>
                  <th
                    scope="row"
                    className="sticky left-0 p-3 align-top font-semibold"
                    style={stickyCol}
                  >
                    {row.label}
                  </th>
                  {row.cells.map((cell, i) => (
                    <td key={TOOLS[i]} className="p-3 align-top" style={{ borderLeft: border }}>
                      <Rich text={cell.text} />
                      {cell.src && (
                        <>
                          {' '}
                          <a
                            href={cell.src}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="landing-github-link whitespace-nowrap text-xs underline"
                            style={muted}
                            aria-label={`Source for ${TOOLS[i]}: ${row.label}`}
                          >
                            source
                          </a>
                        </>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm" style={muted}>
          The table scrolls sideways on a narrow screen. tmuxy&apos;s column is release{' '}
          {TMUXY_RELEASE}.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold" style={heading}>
          when to pick something else
        </h2>
        <ul className="flex flex-col gap-3">
          {ALTERNATIVES.map((alt) => (
            <li key={alt.tool}>
              <strong style={{ color: 'var(--text-primary, #e5e5e5)' }}>{alt.tool}</strong>:{' '}
              {alt.text} <Ext href={alt.src}>Its docs</Ext>.
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold" style={heading}>
          when tmuxy fits
        </h2>
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>
            You already use tmux and want a mouse, menus and a GUI on top, with the same tmux
            underneath.
          </li>
          <li>
            You work on remote boxes over SSH and don&apos;t want to install anything there. The
            desktop app needs only tmux 3.2 or newer on the other side.
          </li>
          <li>
            You run several coding agents and want to see which one needs you, from the desktop or a
            browser.
          </li>
          <li>
            You want to upgrade or restart the app without losing what runs in your panes. tmux
            keeps it, and tmuxy reattaches.
          </li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold" style={heading}>
          what tmuxy lacks
        </h2>
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>Phones work through the browser, and that is experimental. There is no phone app.</li>
          <li>There is no Windows build.</li>
          <li>
            Agent states need setup: <Code>tmuxy agent install</Code> for Claude Code, Codex and
            Antigravity, or a program that reports OSC 7501. For agents without hooks, tmuxy reads
            the screen and can guess wrong.
          </li>
          <li>
            A reboot ends your running programs. tmuxy brings back the shape of each session (tabs,
            splits, folders, commands), not the processes.
          </li>
          <li>It is under active development and has had no security audit.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-bold" style={heading}>
          try it, or move over
        </h2>
        <p>
          The{' '}
          <a href="/" className="landing-github-link underline">
            live demo
          </a>{' '}
          runs tmuxy on tmux in your browser, nothing to install. Coming from another tool? These
          pages map the words and keys across:{' '}
          {COMING_FROM.map((c, i) => (
            <span key={c.page}>
              <Ext href={`${GUIDES}/${c.page}`}>{c.tool}</Ext>
              {i < COMING_FROM.length - 1 ? ', ' : '.'}
            </span>
          ))}
        </p>
      </section>

      <footer className="flex flex-col gap-1 text-sm" style={muted}>
        <p>Checked on {CHECKED_ON}, against each tool&apos;s own docs, README and LICENSE.</p>
        <p>
          These tools move fast. If a cell is wrong or out of date,{' '}
          <Ext href={ISSUES}>open an issue on GitHub</Ext> and I will fix it.
        </p>
      </footer>
    </main>
  );
}
