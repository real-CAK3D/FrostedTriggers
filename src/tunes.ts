// Written by tools/make-music.py: how long each piece lasts in seconds, and whether it repeats.
export const TUNES = {
  title: { long: 45.714286, loop: true },
  waiting: { long: 48.000000, loop: true },
  frost: { long: 34.285714, loop: true },
  dust: { long: 38.400000, loop: true },
  neon: { long: 32.542381, loop: true },
  toxic: { long: 41.739138, loop: true },
  final: { long: 27.428571, loop: true },
  win: { long: 7.200000, loop: false },
  lose: { long: 9.473673, loop: false },
} as const;
export type Tune = keyof typeof TUNES;
export const LEAD_IN = 0.1; // seconds of the loop repeated at each end of the file
