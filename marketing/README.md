# marketing

The clips and the video that show tmuxy, as code. Nothing here ships in the app or runs in CI. The finished files are too big for git, so they live elsewhere.

## proof/

A 17 second clip: quit tmuxy, attach with plain tmux, and the same panes are still running. It is one take, with no cut. `record.sh` fails if the panes or their processes changed.

```bash
marketing/proof/record.sh /tmp/proof          # the take, on a virtual screen
node marketing/proof/caption.mjs /tmp/proof   # captions, then proof.mp4 and proof.gif
```

The real desktop app and an xterm run in a `bwrap` box with its own home, user and host name. It can't touch your tmux sessions, and your machine's name can't end up in the clip. `marketing/box.sh` lists what it needs.

## video/

Films of tmuxy at work, drawn with three.js: a 21 second one, and a short looping GIF for each feature. The screens lead: the camera frames the part that matters, and a laptop and a phone only snap in and out between scenes. The README's hero is the exception: both devices side by side, and a camera that holds still.

```bash
cd marketing/video && npm ci
node render.mjs --serve                                  # play the 21 second film in your browser
node render.mjs --film mouse --at 1,3 --out /tmp/stills  # a few frames of one film
node render.mjs --out /tmp/film.mp4 --size 1920x1080     # the 21 second film
node render.mjs --film mouse --fps 30 --out /tmp/mouse.mp4 --gif /tmp/mouse.gif
node render.mjs --film hero --size 1600x900 --fps 30 --gif-width 1000 --out /tmp/hero.mp4 --gif /tmp/hero.gif  # the README's hero
node render.mjs --film mouse --flat --gif-width 800 --out /tmp/m.mp4 --gif /tmp/mouse.gif  # the plain screencast, no 3D
```

- `marketing/video/films/`: one file per film, its storyboard as data. Clips, captions, clicks, camera and devices, all as cues with a time. `film.js` is the 21 second one, `hero.js` the README's 3D hero; the others are the README's feature GIFs, rendered `--flat` (their laptop clips, cut at the film's times and speeds). Start here to change one.
- `marketing/video/src/scene.js`: the laptop, the phone, the light and the camera. `marketing/video/src/timeline.js` reads the cues.
- `marketing/video/clips/`: what plays on the screens. The app and the agent are real: Claude Code, in tmuxy.

`marketing/video/record/record.sh [scene...]` records the clips again, one `bwrap` box per scene, with Claude Code signed in as you (`CLAUDE=1` in `marketing/box.sh`). Each take waits on Claude's state (`tmuxy agent wait`), so a slow answer only makes the take longer. A new take has new timings, so check the cues of every film that uses its clip. Record with a build of today's `main` (`TMUXY_APP`), or the clip shows an old app. The quit clip is cut from the proof take.

The `sync` scene records a laptop and a phone on one session in one take, on one clock (`sync-laptop.mp4`, `sync-phone.mp4`). Cut both at the same times, as `hero.js` does, or they stop matching. It sets a fixed `@tmuxy-size`, so both screens draw the same grid.

The same feature films play on tmuxy.sh, from `packages/tmuxy-demo/public/screencasts/`: the `--flat` mp4s, scaled to 960 px wide with `-crf 27` (about 200 KB each). After a film changes, encode its file there again.

Both need ffmpeg, and Chrome through `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Both record inside `marketing/box.sh`, the `bwrap` box.
