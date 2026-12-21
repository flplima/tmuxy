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

A 21 second film of tmuxy at work, drawn with three.js. The screens lead: the camera frames the part that matters, and a laptop and a phone only snap in and out between scenes.

```bash
cd marketing/video && npm ci
node render.mjs --serve                          # play it in your browser
node render.mjs --at 3.5,11.2 --out /tmp/stills  # a few frames
node render.mjs --out /tmp/film.mp4              # the whole film, 720p at 60 fps
node render.mjs --out /tmp/film.mp4 --size 1920x1080
```

- `marketing/video/src/timeline.js`: the storyboard. Clips, captions, clicks, camera and devices, all as cues with a time. Start here to change the film.
- `marketing/video/src/scene.js`: the laptop, the phone, the light and the camera.
- `clips/`: what plays on the screens. The app is real. The agent is a stand-in, `marketing/video/record/agent.py`: its run is scripted, but it reports its state and asks its questions through the same `tmuxy pane` commands a real agent uses.

`marketing/video/record/record.sh` records the clips again. A new take has new timings, so check the cues after it. The quit clip is cut from the proof take.

Both need ffmpeg, and Chrome through `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Both record inside `marketing/box.sh`, the `bwrap` box.
