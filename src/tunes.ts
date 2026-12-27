// How long each piece lasts in seconds, and whether it repeats. The first three are made ready by tools/add-music.py, the last two by tools/make-music.py.
export const TUNES = {
  title: { long: 108, loop: true }, // Determined Pursuit by Emma_MA
  lobby: { long: 76.8, loop: true }, // Electric City, part 1, by Tsorthan Grove
  match: { long: 115.2, loop: true }, // Electric City, part 2
  win: { long: 7.2, loop: false },
  lose: { long: 9.473673, loop: false },
} as const;
export type Tune = keyof typeof TUNES;
export const LEAD_IN = 0.1; // seconds of the loop repeated at each end of the file
