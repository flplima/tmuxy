# marketing

The clips and the video that show tmuxy, as code. Nothing here ships in the app or runs in CI. The finished files are too big for git, so they live elsewhere.

## proof/

A 17 second clip: quit tmuxy, attach with plain tmux, and the same panes are still running. It is one take, with no cut. `record.sh` fails if the panes or their processes changed.

```bash
marketing/proof/record.sh /tmp/proof          # the take, on a virtual screen
node marketing/proof/caption.mjs /tmp/proof   # captions, then proof.mp4 and proof.gif
```

The real desktop app and an xterm run in a `bwrap` box with its own home, user and host name. It can't touch your tmux sessions, and your machine's name can't end up in the clip. `record.sh` lists what it needs.

## video/

A 40 second film of a laptop and a phone, drawn with three.js. The screens are still images for now, so this is a rough cut to settle the timing.

```bash
cd marketing/video && npm install
node render.mjs --serve                      # play it in your browser
node render.mjs --at 6,23 --out /tmp/stills  # a few frames
node render.mjs --out /tmp/film.mp4          # the whole film, 720p
node render.mjs --out /tmp/film.mp4 --size 1920x1080 --fps 60
```

- `marketing/video/src/timeline.js`: the storyboard. Screens, captions, camera and devices, all as times and values. Start here to change the film.
- `marketing/video/src/scene.js`: the laptop, the phone and the light.
- `screens/`: one image per screen the film shows. The agent and plan ones come from the README clips, the `quit-` ones from the proof take, and the phone ones from a real `tmuxy pane ask`.

Both need ffmpeg, and Chrome through `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`.
