'use client';

import { type ReactNode, useEffect, useRef } from 'react';

interface Screencast {
  file: string;
  /** What happens in it, for whoever can't see it. */
  description: string;
  title: ReactNode;
  text: string;
}

const SCREENCASTS: Screencast[] = [
  {
    file: 'needs-you',
    description:
      'Claude Code works in one tab while you watch another. When it asks to edit a file, a warning lights up on its tab. One click goes there, and the edit is approved.',
    title: 'See who needs you',
    text: 'a warning on the tab of the agent that asks, one click away.',
  },
  {
    file: 'preview',
    description:
      'Claude Code adds a step to plan.md. Beside it, the markdown preview follows, and the mermaid diagram grows a new branch.',
    title: 'Live previews',
    text: 'markdown and mermaid, updating while the agent writes.',
  },
  {
    file: 'team',
    description:
      'Claude Code is asked for an agent team of two. Its tmux teammate mode splits two panes, and each teammate works in its own.',
    title: 'Claude Code teammates',
    text: 'its tmux teammate mode splits real panes, and tmuxy draws them.',
  },
  {
    file: 'mouse',
    description:
      'Right-click a pane and pick Split Pane Right, drag the divider, split again from the menu, then open the tab overview.',
    title: (
      <>
        No <code>&lt;prefix&gt; %</code> needed
      </>
    ),
    text: 'split, resize and look over your tabs with the mouse.',
  },
  {
    file: 'float',
    description:
      'An animated picture draws in a pane. Then a floating pane opens over the layout, runs the tests and closes.',
    title: 'More than text',
    text: 'pictures in a pane, and floating panes on top.',
  },
  {
    file: 'still-tmux',
    description:
      'tmuxy is quit from its menu. In a plain terminal, tmux -L tmuxy attach shows the same panes, still running.',
    title: 'Still tmux',
    text: 'quit tmuxy, attach with plain tmux, and every pane is still running.',
  },
];

/** Plays while it is on screen; with reduced motion, only when you press play. */
function LoopingVideo({ file, description }: Pick<Screencast, 'file' | 'description'>) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      video.controls = true;
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        // A browser may refuse to autoplay (a phone saving power): offer its controls.
        if (entry.isIntersecting) {
          video.play().catch((error: DOMException) => {
            if (error.name === 'NotAllowedError') video.controls = true;
          });
        } else {
          video.pause();
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, []);

  return (
    <video
      ref={ref}
      src={`/screencasts/${file}.mp4`}
      aria-label={description}
      width={960}
      height={600}
      loop
      muted
      playsInline
      preload="metadata"
      className="h-auto w-full rounded"
      style={{ border: '1px solid var(--border-medium, #333)' }}
    />
  );
}

export function Screencasts() {
  return (
    <section aria-labelledby="screencasts-heading">
      <h2
        id="screencasts-heading"
        className="text-2xl font-bold mb-4 mt-8"
        style={{ color: 'var(--accent-green)', textAlign: 'left' }}
      >
        what does it look like?
      </h2>
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        {SCREENCASTS.map(({ file, description, title, text }) => (
          <figure key={file}>
            <LoopingVideo file={file} description={description} />
            <figcaption
              className="mt-2 text-sm"
              style={{ lineHeight: '1.6', textAlign: 'left', color: 'var(--text-secondary)' }}
            >
              <b style={{ color: 'var(--text-primary)' }}>{title}</b>: {text}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
