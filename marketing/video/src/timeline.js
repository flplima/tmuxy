// What every film shares: its defaults, and how a track of cues is read.
// A film is a file in films/, its storyboard as data. Times are in seconds.

const DEFAULTS = {
  LAPTOP_CLIPS: [],
  PHONE_CLIPS: [],
  CAPTIONS: [],
  TITLE: null,
  TAPS: [],
  LID: [[0, 106]],
  LAPTOP_DROP: [[0, 0]],
  PHONE_RISE: [[0, 0]],
  // Where the phone stands once it is up, and its lean back and turn in degrees.
  PHONE_STAND: { at: [0, 1.3, 1.2], lean: 0, turn: 0 },
  // Seconds the end takes to dissolve into the start, so a GIF loops with no
  // jump. 0 plays it once.
  LOOP: 0,
  // Frames a second and colours of its GIF: a busy film needs fewer of both
  // to stay under the 4 MB a README can show.
  GIF: { fps: 15, colors: 112 },
};

/** The film called `name`, with every track it leaves out at rest. */
export async function loadFilm(name) {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`no film called ${name}`);
  const film = { ...DEFAULTS, ...(await import(`../films/${name}.js`)) };
  film.CLIPS = [...new Set([...film.LAPTOP_CLIPS, ...film.PHONE_CLIPS].map(([, clip]) => clip))];
  return film;
}

const smooth = (x) => 1 - (1 - x) ** 4;
/** Goes a little past the end and comes back, as a thing with weight does. */
const spring = (x) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;

/** The cue playing at `t`, the value before it, and how far along it is. */
export function cueAt(cues, t) {
  const last = cues.findLastIndex(([time]) => time <= t);
  const [time, value, seconds] = cues[Math.max(last, 0)];
  const before = cues[Math.max(last - 1, 0)][1];
  const x = seconds ? Math.min(1, (t - time) / seconds) : 1;
  return { before, value, x, held: t - time };
}

/** The value of a number track at `t`. */
export function numberAt(cues, t) {
  const { before, value, x } = cueAt(cues, t);
  return before + (value - before) * spring(x);
}

export { smooth };

/** The clip a screen plays at `t` and the second it is at, or null. */
export function clipAt(clips, t) {
  const playing = clips.findLast(([from]) => from <= t);
  if (!playing) return null;
  const [from, name, start, speed] = playing;
  return { name, second: start + (t - from) * speed };
}
