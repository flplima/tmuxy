'use client';

import type { ReactNode } from 'react';
import { CopyTextButton } from '@/components/InstallCommand';

const DOCS_BASE = 'https://github.com/flplima/tmuxy/blob/main/docs';

function Code({ children }: { children: ReactNode }) {
  return (
    <code
      className="rounded px-1 py-0.5 text-xs break-words"
      style={{
        background: 'var(--bg-black, #000)',
        color: 'var(--text-primary)',
        border: '1px solid var(--border-medium, #333)',
      }}
    >
      {children}
    </code>
  );
}

interface AgentRow {
  ask: string;
  does: ReactNode;
}

const AGENT_ROWS: AgentRow[] = [
  {
    ask: '"Open the dev server beside me"',
    does: (
      <>
        Starts it in a labelled pane you can scroll and type into (
        <Code>tmuxy pane run --split right --label dev -- npm run dev</Code>).
      </>
    ),
  },
  {
    ask: '"Run the tests and tell me when they finish"',
    does: (
      <>
        Runs them in a visible pane and waits for the exit code (
        <Code>tmuxy pane run --wait -- npm test</Code>).
      </>
    ),
  },
  {
    ask: '"Ask me before typing into my shell"',
    does: (
      <>
        Shows an approval prompt on that pane first (<Code>tmuxy pane send -t</Code>). Add{' '}
        <Code>permissions.json</Code> to block commands like <Code>Send(rm *)</Code> without asking.
      </>
    ),
  },
  {
    ask: '"Check with me before deploying"',
    does: (
      <>
        Pops a question over the pane on desktop, browser and phone (<Code>tmuxy pane ask</Code>).
      </>
    ),
  },
  {
    ask: '"Show me the plan as you write it"',
    does: (
      <>
        Opens a live markdown or mermaid preview that follows edits (<Code>tmuxy open plan.md</Code>
        ).
      </>
    ),
  },
  {
    ask: '"Spin up a helper to fix the tests"',
    does: (
      <>
        Starts another agent in its own pane, waits for it, and reads back its report (
        <Code>tmuxy agent start</Code>, <Code>agent wait</Code>, <Code>pane report</Code>).
      </>
    ),
  },
  {
    ask: '"Ping me when an agent needs me"',
    does: (
      <>
        Lights up the pane, tab, status line and inbox (<Code>prefix A</Code>).{' '}
        <Code>prefix U</Code> jumps straight there, and <Code>tmuxy server</Code> can push a notice
        to your phone.
      </>
    ),
  },
];

function CommandRow({ command, note }: { command: string; note?: string }) {
  return (
    <div
      className="mb-3 flex items-center gap-3 rounded px-3 py-2 text-sm"
      style={{
        background: 'var(--bg-black, #000)',
        border: '1px solid var(--border-medium, #333)',
        textAlign: 'left',
      }}
    >
      <code className="flex-1 min-w-0 break-words" style={{ color: 'var(--text-primary)' }}>
        <span style={{ color: 'var(--text-muted)', userSelect: 'none' }}>$ </span>
        {command}
        {note && <span style={{ color: 'var(--text-muted)' }}> {note}</span>}
      </code>
      <CopyTextButton text={command} ariaLabel={`Copy ${command}`} />
    </div>
  );
}

export function AgentsSection() {
  return (
    <section id="agents" aria-labelledby="agents-heading">
      <h2
        id="agents-heading"
        className="text-2xl font-bold mb-4 mt-8"
        style={{ color: 'var(--accent-green)', textAlign: 'left' }}
      >
        what about coding agents?
      </h2>
      <p className="mb-4" style={{ lineHeight: '1.7' }}>
        tmuxy gives your coding agent eyes and hands in your session, without stealing focus.
      </p>

      <table className="w-full border-collapse text-sm mb-6" style={{ textAlign: 'left' }}>
        <thead className="hidden sm:table-header-group">
          <tr style={{ borderBottom: '1px solid var(--border-medium, #333)' }}>
            <th
              scope="col"
              className="py-2 pr-4 font-semibold"
              style={{ color: 'var(--text-primary)', width: '36%' }}
            >
              You ask
            </th>
            <th scope="col" className="py-2 font-semibold" style={{ color: 'var(--text-primary)' }}>
              Your agent does
            </th>
          </tr>
        </thead>
        <tbody>
          {AGENT_ROWS.map((row) => (
            <tr
              key={row.ask}
              className="flex flex-col gap-1 py-3 sm:table-row"
              style={{ borderBottom: '1px solid var(--border-medium, #333)' }}
            >
              <td
                className="sm:py-3 sm:pr-4 sm:align-top font-semibold"
                style={{ color: 'var(--text-primary)', lineHeight: '1.6' }}
              >
                {row.ask}
              </td>
              <td
                className="sm:py-3 sm:align-top"
                style={{ color: 'var(--text-secondary)', lineHeight: '1.6' }}
              >
                {row.does}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mb-3" style={{ lineHeight: '1.7' }}>
        One command sets up hooks and the tmuxy skill for Claude Code, Codex and Antigravity (plus
        the skill for OpenCode, Pi and Crush):
      </p>
      <CommandRow command="tmuxy agent install" />

      <p className="mb-3" style={{ lineHeight: '1.7' }}>
        For any other MCP client (Cursor, Zed, or anything that speaks Streamable HTTP), run{' '}
        <Code>tmuxy server</Code> and point it at <Code>/mcp</Code>:
      </p>
      <CommandRow command="tmuxy mcp" note="# http://127.0.0.1:9000/mcp, or --read-only" />

      <p className="mb-3" style={{ lineHeight: '1.7' }}>
        More in the{' '}
        <a
          href={`${DOCS_BASE}/MCP.md`}
          target="_blank"
          rel="noopener noreferrer"
          className="landing-github-link"
          style={{ color: 'var(--text-primary)', whiteSpace: 'nowrap' }}
        >
          <span style={{ textDecoration: 'underline' }}>MCP docs</span> {'\uF08E'}
        </a>{' '}
        and{' '}
        <a
          href={`${DOCS_BASE}/PERMISSIONS.md`}
          target="_blank"
          rel="noopener noreferrer"
          className="landing-github-link"
          style={{ color: 'var(--text-primary)', whiteSpace: 'nowrap' }}
        >
          <span style={{ textDecoration: 'underline' }}>send permissions</span> {'\uF08E'}
        </a>
        .
      </p>
    </section>
  );
}
