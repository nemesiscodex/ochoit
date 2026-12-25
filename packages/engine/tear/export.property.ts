import assert from "node:assert/strict";

import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/bun";

import { createSong, getSongUnits, renderSong, setTrack, type Song } from "../src";

// These fail today. They stay out of `pnpm test` until export is fixed, and run with `pnpm test:tear`.

const sampleRate = 8000;
const steps = 8;

/** A file must sound like the song with silence after it. Its loop end is where the two could differ. */
function assertRingsOut(song: Song) {
  const file = renderSong(song, 1, sampleRate).left;
  const longer = renderSong({ ...song, steps: steps * 2 }, 1, sampleRate).left;
  const difference = file.reduce((top, value, index) => Math.max(top, Math.abs(value - longer[index]!)), 0);
  assert.ok(difference < 0.02, `the file is off by ${difference.toFixed(3)}`);
}

propTest(
  "a clip near the end rings out in an exported file",
  property(gen.int({ min: 1, max: 4 }), (stepsFromEnd) => {
    const bytes = Uint8Array.from({ length: 4000 }, (_, index) => (index & 8 ? 0xff : 0));
    const song = { ...createSong("nes"), steps, banks: { samples: [{ name: "a", rate: 15, bytes }], waves: [] } };
    const at = getSongUnits(song) - stepsFromEnd * 24;
    assertRingsOut(setTrack(song, "sample", { notes: [{ at, length: 24, pitch: 15, params: { sample: 0 } }] }));
  }),
);

propTest(
  "a short last note is heard in an exported file",
  property(gen.int({ min: 1, max: 24 }), (unitsFromEnd) => {
    const song = { ...createSong("nes"), steps };
    const at = getSongUnits(song) - unitsFromEnd;
    const params = { duty: 2, volume: 12 };
    assertRingsOut(setTrack(song, "pulse1", { notes: [{ at, length: unitsFromEnd, pitch: 60, params }] }));
  }),
);
