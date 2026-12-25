import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/vitest";
import { expect } from "vitest";

import {
  createSong,
  createSongLink,
  doubleSong,
  getMachine,
  getSongUnits,
  layNotes,
  Player,
  readSongFromHash,
  resizeSong,
  setTrack,
  type Song,
} from "../src";

const sampleRate = 8000;

const songs = gen
  .record({
    machine: gen.constantFrom("nes" as const, "gameboy" as const),
    voice: gen.int({ min: 0, max: 3 }),
    bpm: gen.constantFrom(120, 140, 300),
    steps: gen.int({ min: 4, max: 8 }),
    title: gen.string({ maxLength: 6 }),
    notes: gen.array(gen.tuple(gen.int({ min: 0, max: 200 }), gen.int({ min: 1, max: 60 })), { minLength: 1, maxLength: 4 }),
  })
  .map(({ machine, voice, notes, ...rest }): Song => {
    const song = { ...createSong(machine), ...rest };
    const spec = getMachine(machine).spec.voices[voice]!;
    const params = Object.fromEntries(spec.controls.map((control) => [control.id, control.initial]));
    const units = getSongUnits(song);
    const pitch = spec.keys.kind === "notes" ? 60 : 5;
    return setTrack(song, spec.id, {
      notes: layNotes([], notes.map(([at, length]) => ({ at: at % units, length, pitch, params })), units),
    });
  });

const countNotes = (song: Song) => Object.values(song.voices).reduce((sum, track) => sum + track.notes.length, 0);

function countHits(song: Song, loops: number) {
  const player = new Player(song, sampleRate);
  const noteOn = player.core.noteOn.bind(player.core);
  let hits = 0;
  player.core.noteOn = (...note) => {
    hits += 1;
    noteOn(...note);
  };
  player.play({ loops });

  while (player.playing) {
    const block = () => new Float32Array(512);
    player.render(block(), block(), player.spec.voices.map(block));
  }

  return hits;
}

propTest(
  "every note plays once per loop",
  property(songs, gen.int({ min: 1, max: 3 }), (song, loops) => {
    expect(countHits(song, loops)).toBe(countNotes(song) * loops);
  }),
);

propTest(
  "a link opens as the same song",
  property(songs, (song) => {
    expect(readSongFromHash(new URL(createSongLink("https://example.com", song)).hash)).toEqual(song);
  }),
);

propTest(
  "halving a doubled loop gives the song back",
  property(songs, (song) => {
    expect(resizeSong(doubleSong(song), song.steps)).toEqual(song);
  }),
);
