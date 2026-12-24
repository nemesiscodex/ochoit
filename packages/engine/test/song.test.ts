import { describe, expect, it } from "vitest";

import {
  createSong,
  doubleSong,
  getInitialParams,
  getMachine,
  getMutedMask,
  getPitchForMidiNote,
  getSnapUnits,
  layNotes,
  machines,
  parseNoteName,
  resizeSong,
  setTrack,
  TakeRecorder,
  UNITS_PER_STEP,
  type Note,
} from "../src";

const step = UNITS_PER_STEP;
const note = (at: number, length: number, pitch = 60): Note => ({ at: at * step, length: length * step, pitch, params: {} });
const shape = (notes: readonly Note[]) => notes.map(({ at, length, pitch }) => [at / step, length / step, pitch]);

describe("notes on one hardware voice", () => {
  it("cuts a long note where a new one starts and removes notes it covers", () => {
    const notes = layNotes([note(0, 4), note(5, 1, 62), note(8, 2, 64)], [note(2, 5, 70)], 16 * step);

    expect(shape(notes)).toEqual([
      [0, 2, 60],
      [2, 5, 70],
      [8, 2, 64],
    ]);
  });

  it("never lets a note run past the loop", () => {
    expect(shape(layNotes([], [note(14, 8)], 16 * step))).toEqual([[14, 2, 60]]);
  });
});

describe("loops", () => {
  const song = setTrack(createSong("nes"), "pulse1", { notes: [note(0, 1), note(30, 2)] });

  it("doubles with a copy of the music", () => {
    const doubled = doubleSong(song);

    expect(doubled.steps).toBe(64);
    expect(shape(doubled.voices.pulse1!.notes)).toEqual([
      [0, 1, 60],
      [30, 2, 60],
      [32, 1, 60],
      [62, 2, 60],
    ]);
  });

  it("stops doubling at the longest loop", () => {
    expect(doubleSong(resizeSong(song, 128)).steps).toBe(128);
  });

  it("trims notes a shorter loop has no room for", () => {
    expect(shape(resizeSong(song, 31).voices.pulse1!.notes)).toEqual([
      [0, 1, 60],
      [30, 1, 60],
    ]);
  });
});

it("solo silences the other voices, and mute wins over solo", () => {
  const solo = setTrack(createSong("nes"), "triangle", { solo: true });

  expect(getMutedMask(solo)).toBe(0b11011);
  expect(getMutedMask(setTrack(solo, "triangle", { muted: true }))).toBe(0b11111);
});

describe("MIDI keys", () => {
  const voice = (id: string) => getMachine("nes").spec.voices.find((candidate) => candidate.id === id)!;

  it("plays notes the timer can reach and refuses the rest", () => {
    expect(getPitchForMidiNote(voice("pulse1"), 33)).toBe(33);
    expect(getPitchForMidiNote(voice("pulse1"), 32)).toBeNull();
  });

  it("maps sixteen drum pads onto the sixteen noise speeds, and wraps other keys", () => {
    expect(getPitchForMidiNote(voice("noise"), 36)).toBe(0);
    expect(getPitchForMidiNote(voice("noise"), 51)).toBe(15);
    expect(getPitchForMidiNote(voice("noise"), 35)).toBe(15);
  });
});

it("every machine describes itself consistently", () => {
  for (const { spec, tuning } of machines) {
    expect(new Set(spec.voices.map((voice) => voice.id)).size).toBe(spec.voices.length);

    for (const voice of spec.voices) {
      const params = getInitialParams(voice);
      expect(voice.velocityControl === undefined || voice.velocityControl in params).toBe(true);

      if (voice.keys.kind === "notes") {
        for (let pitch = voice.keys.low; pitch <= voice.keys.high; pitch += 1) {
          expect(Math.abs(tuning(voice.id, pitch)!.cents)).toBeLessThan(50);
        }
      } else {
        expect(tuning(voice.id, 0)).toBeNull();
      }
    }
  }
});

it("reads note names", () => {
  expect(["C4", "A4", "Bb3", "F#3", "Cb4"].map(parseNoteName)).toEqual([60, 69, 58, 54, 59]);
});

describe("recording over a loop", () => {
  const options = { songUnits: 16 * step, snapUnits: getSnapUnits("step"), returnsToHeld: true };
  const params = {};

  it("snaps a slightly early key to its step", () => {
    const take = new TakeRecorder();
    take.press("pulse1", 60, params, 4 * step - 5, options);

    expect(take.release("pulse1", 60, 6 * step + 3, options)).toMatchObject({ voiceId: "pulse1", note: note(4, 2) });
  });

  it("puts a key played just before the loop point on the first beat", () => {
    const take = new TakeRecorder();
    take.press("pulse1", 60, params, 16 * step - 4, options);

    expect(take.release("pulse1", 60, 17 * step, options)?.note.at).toBe(0);
  });

  it("ends the old note when a new key takes the voice", () => {
    const take = new TakeRecorder();
    take.press("pulse1", 60, params, 0, options);

    expect(take.press("pulse1", 64, params, 2 * step, options)).toMatchObject({ voiceId: "pulse1", note: note(0, 2) });
    expect(take.release("pulse1", 60, 3 * step, options)).toBeNull();
    expect(take.release("pulse1", 64, 4 * step, options)?.note).toMatchObject({ at: 2 * step, pitch: 64 });
  });

  it("drops keys from the count-in but keeps one that was only a little early", () => {
    const take = new TakeRecorder();
    take.press("pulse1", 60, params, -3 * step, options);
    expect(take.release("pulse1", 60, -2 * step, options)).toBeNull();

    take.press("pulse1", 62, params, -5, options);
    expect(take.release("pulse1", 62, step, options)?.note.at).toBe(0);
  });

  it("writes down the note you return to when you let go of a trill", () => {
    const take = new TakeRecorder();
    take.press("pulse1", 60, params, 0, options);
    take.press("pulse1", 64, params, 2 * step, options);
    expect(take.release("pulse1", 64, 3 * step, options)?.note).toEqual(note(2, 1, 64));
    expect(take.release("pulse1", 60, 8 * step, options)?.note).toEqual(note(3, 5, 60));
  });

  it("does not return to a pad still held, because the drums do not either", () => {
    const take = new TakeRecorder();
    const pads = { ...options, returnsToHeld: false };
    take.press("noise", 3, params, 0, pads);
    take.press("noise", 9, params, 2 * step, pads);
    take.release("noise", 9, 3 * step, pads);
    expect(take.release("noise", 3, 8 * step, pads)).toBeNull();
  });

  it("says when a note was let go before the step it landed on", () => {
    const take = new TakeRecorder();
    take.press("pulse1", 60, params, 4 * step - 11, options);
    expect(take.release("pulse1", 60, 4 * step - 8, options)?.isAhead).toBe(true);
    take.press("pulse1", 60, params, 5 * step, options);
    expect(take.release("pulse1", 60, 6 * step, options)?.isAhead).toBe(false);
  });

  it("keeps free timing to the unit", () => {
    const take = new TakeRecorder();
    const free = { ...options, snapUnits: getSnapUnits("free") };
    take.press("noise", 3, params, 31.4, free);

    expect(take.release("noise", 3, 40, free)?.note).toMatchObject({ at: 31, length: 9 });
  });
});
