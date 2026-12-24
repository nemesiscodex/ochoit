import { describe, expect, it } from "vitest";

import {
  createSong,
  encodeWav,
  getInitialParams,
  getMachine,
  machines,
  Player,
  renderSong,
  setTrack,
  UNITS_PER_STEP,
  type Song,
} from "../src";
import { rms, SAMPLE_RATE } from "./audio";

const params = getInitialParams(getMachine("nes").spec.voices[0]!);

/** 120 bpm in sixteenths is 0.125 s a step. */
const stepSeconds = 0.125;

function songWith(steps: [at: number, length: number, pitch: number][], changes: Partial<Song> = {}) {
  return setTrack({ ...createSong("nes"), steps: 8, ...changes }, "pulse1", {
    notes: steps.map(([at, length, pitch]) => ({
      at: at * UNITS_PER_STEP,
      length: length * UNITS_PER_STEP,
      pitch,
      params,
    })),
  });
}

function run(player: Player, seconds: number) {
  const length = Math.round(seconds * SAMPLE_RATE);
  const left = new Float32Array(length);
  const scopes = player.spec.voices.map(() => new Float32Array(length));
  player.render(left, new Float32Array(length), scopes);
  return { left, scopes };
}

const isSounding = (scope: Float32Array, seconds: number) =>
  scope.subarray(seconds * SAMPLE_RATE, (seconds + 0.02) * SAMPLE_RATE).some((value) => value > 0);

describe("playing a loop", () => {
  it("starts notes on their step, to the nearest video frame, and stops them", () => {
    const player = new Player(songWith([[2, 2, 69]]), SAMPLE_RATE);
    player.play();
    const { scopes } = run(player, 1);
    const first = scopes[0]!.findIndex((value) => value > 0) / SAMPLE_RATE;

    expect(Math.abs(first - 2 * stepSeconds)).toBeLessThan(0.0095);
    expect(isSounding(scopes[0]!, 3 * stepSeconds)).toBe(true);
    expect(isSounding(scopes[0]!, 4 * stepSeconds + 0.02)).toBe(false);
  });

  it("is neither early nor late on average", () => {
    const steps = Array.from({ length: 32 }, (_, step) => [step, 0.5, 69] as [number, number, number]);
    const player = new Player(songWith(steps, { steps: 32, bpm: 133 }), SAMPLE_RATE);
    player.play();
    const wave = run(player, 3.5).scopes[0]!;
    const exact = 60 / 133 / 4;
    const errors = steps.map(([step]) => {
      const from = Math.max(0, Math.round((step - 0.3) * exact * SAMPLE_RATE));
      return (from + wave.subarray(from).findIndex((value) => value > 0)) / SAMPLE_RATE - step * exact;
    });

    expect(Math.abs(errors.reduce((sum, error) => sum + error, 0) / errors.length)).toBeLessThan(0.003);
  });

  it("comes round again and keeps time over many loops", () => {
    const player = new Player(songWith([[0, 1, 69]]), SAMPLE_RATE);
    player.play();
    run(player, 20.05);
    const { scopes } = run(player, 0.2);

    expect(player.elapsed / UNITS_PER_STEP).toBeCloseTo(20.25 / stepSeconds, 1);
    expect(isSounding(scopes[0]!, 0)).toBe(true);
    expect(isSounding(scopes[0]!, 0.12)).toBe(false);
  });

  it("leaves a gap between two equal notes in a row", () => {
    const player = new Player(songWith([[0, 1, 69], [1, 1, 69]]), SAMPLE_RATE);
    player.play();
    const wave = run(player, 0.25).scopes[0]!;
    let silent = 0;
    let longest = 0;
    wave.subarray(0, 0.2 * SAMPLE_RATE).forEach((value) => {
      silent = value > 0 ? 0 : silent + 1;
      longest = Math.max(longest, silent);
    });

    expect(longest / SAMPLE_RATE).toBeGreaterThan(0.01);
    expect(longest / SAMPLE_RATE).toBeLessThan(0.04);
  });

  it("counts in before the first note, with clicks and no music", () => {
    const player = new Player(songWith([[0, 4, 69]]), SAMPLE_RATE);
    player.play({ countInBeats: 4 });
    const { left, scopes } = run(player, 2.1);

    expect(rms(left.subarray(0, 0.02 * SAMPLE_RATE))).toBeGreaterThan(0.05);
    expect(isSounding(scopes[0]!, 1.9)).toBe(false);
    expect(isSounding(scopes[0]!, 2.03)).toBe(true);
  });
});

describe("playing live", () => {
  it("sounds at once, without waiting for the next frame", () => {
    const player = new Player(createSong("nes"), SAMPLE_RATE);
    run(player, 0.1003);
    player.noteOn(0, 69, params);

    expect(run(player, 0.003).scopes[0]!.some((value) => value > 0)).toBe(true);
  });

  it("takes the voice from the song until the key is let go", () => {
    const player = new Player(songWith([[0, 8, 45]]), SAMPLE_RATE);
    player.play();
    run(player, 0.05);
    player.noteOn(0, 81, params);
    run(player, 0.05);
    const high = player.core.registers[2]! | ((player.core.registers[3]! & 7) << 8);

    expect(high).toBe(getMachine("nes").tuning("pulse1", 81)!.register);

    player.noteOff(0, 81);
    expect(isSounding(run(player, 0.1).scopes[0]!, 0.02)).toBe(false);
    expect(isSounding(run(player, 1).scopes[0]!, 0.85)).toBe(true);
  });

  it("goes back to the key still held", () => {
    const player = new Player(createSong("nes"), SAMPLE_RATE);
    player.noteOn(0, 60, params);
    player.noteOn(0, 64, params);
    player.noteOff(0, 64);

    expect(isSounding(run(player, 0.05).scopes[0]!, 0.01)).toBe(true);

    player.noteOff(0, 60);
    expect(isSounding(run(player, 0.05).scopes[0]!, 0.02)).toBe(false);
  });

  it("silences a note deleted while it sounds", () => {
    const player = new Player(songWith([[0, 8, 45]]), SAMPLE_RATE);
    player.play();
    run(player, 0.1);
    player.setSong(songWith([]));

    expect(isSounding(run(player, 0.1).scopes[0]!, 0.02)).toBe(false);
  });
});

describe("drums and samples", () => {
  const drums = getMachine("nes").spec.voices.findIndex((voice) => voice.id === "noise");
  const hold = { volume: 15, fade: 0, mode: 0 };

  it("does not hit a pad again when another one is let go", () => {
    const player = new Player(createSong("nes"), SAMPLE_RATE);
    player.noteOn(drums, 3, hold);
    player.noteOn(drums, 9, hold);
    player.noteOff(drums, 9);

    expect(isSounding(run(player, 0.05).scopes[drums]!, 0.02)).toBe(false);
  });

  it("cuts a long clip when the song stops", () => {
    const clip = getMachine("nes").samples!.encode("long", Float32Array.from({ length: 24_000 }, (_, i) => Math.sin(i / 9)), 8000);
    const song = setTrack({ ...createSong("nes"), banks: { samples: [clip], waves: [] } }, "sample", {
      notes: [{ at: 0, length: UNITS_PER_STEP, pitch: 0, params: { sample: 0 } }],
    });
    const player = new Player(song, SAMPLE_RATE);
    player.play();
    expect(new Set(run(player, 0.2).scopes[4]).size).toBeGreaterThan(10);

    player.stop();
    run(player, 0.05);
    expect(new Set(run(player, 0.2).scopes[4]).size).toBe(1);
  });
});

describe("a note recorded slightly early", () => {
  it("is not played again by the loop a moment later, but is on the next pass", () => {
    const player = new Player(songWith([]), SAMPLE_RATE);
    player.play();
    run(player, 2 * stepSeconds - 0.05);
    player.setSong(songWith([[2, 1, 69]]));
    player.skipPerformed(0, 2 * UNITS_PER_STEP);
    const { scopes } = run(player, 9 * stepSeconds);

    expect(isSounding(scopes[0]!, 0.09)).toBe(false);
    expect(isSounding(scopes[0]!, 8 * stepSeconds + 0.09)).toBe(true);
  });

  it("does not lose a note the loop has already gone past", () => {
    const player = new Player(songWith([[2, 1, 69]]), SAMPLE_RATE);
    player.play();
    run(player, 3 * stepSeconds);
    player.skipPerformed(0, 2 * UNITS_PER_STEP);

    expect(isSounding(run(player, 8 * stepSeconds).scopes[0]!, 7 * stepSeconds + 0.05)).toBe(true);
  });
});

it("accents the first beat of every loop, whatever its length", () => {
  const player = new Player({ ...createSong("nes"), steps: 12 }, SAMPLE_RATE);
  player.setMetronome(true);
  player.play();
  const { left } = run(player, 3);
  const pitchAt = (beat: number) => {
    const click = left.subarray(Math.max(0, beat * 0.5 * SAMPLE_RATE - 800), beat * 0.5 * SAMPLE_RATE + 2400);
    return click.filter((value, index) => index > 0 && value >= 0 && click[index - 1]! < 0).length;
  };

  expect(pitchAt(3)).toBe(pitchAt(0));
  expect(pitchAt(3)).toBeGreaterThan(pitchAt(1));
});

describe("rendering to a file", () => {
  it.each(machines.map(({ spec }) => spec.id))("starts the %s without a pop", (id) => {
    const { left } = renderSong({ ...createSong(id), steps: 4 });
    expect(left.reduce((top, value) => Math.max(top, Math.abs(value)), 0)).toBeLessThan(0.005);
  });

  it("does not begin the next loop at the end", () => {
    for (const bpm of [97, 120, 133, 151]) {
      const song = songWith([[0, 1, 69]], { bpm });
      const { left } = renderSong(song);
      const end = Math.round((8 * 48_000 * 15) / bpm);
      expect(rms(left.subarray(end - 1500))).toBeLessThan(0.002);
    }
  });

  it.each(machines.map(({ spec }) => spec.id))("makes sound on the %s without clipping", (id) => {
    const { spec } = getMachine(id);
    const song = spec.voices.reduce(
      (current, voice) =>
        setTrack(current, voice.id, {
          notes: [0, 2, 4, 6].map((at) => ({
            at: at * UNITS_PER_STEP,
            length: UNITS_PER_STEP * 2,
            pitch: voice.keys.kind === "notes" ? 57 : 10,
            params: getInitialParams(voice),
          })),
        }),
      { ...createSong(id), steps: 8 },
    );
    const { left, right } = renderSong(song);
    const peak = left.reduce((top, value) => Math.max(top, Math.abs(value)), 0);

    expect(left.length).toBe(Math.round(1.25 * 48_000));
    expect(rms(left.subarray(0, 48_000))).toBeGreaterThan(0.02);
    expect(rms(right.subarray(0, 48_000))).toBeGreaterThan(0.02);
    expect(peak).toBeLessThan(1);
    expect(rms(left.subarray(1.15 * 48_000))).toBeLessThan(0.01);
  });

  it("writes a playable stereo WAV header", () => {
    const view = new DataView(encodeWav({ left: new Float32Array(10), right: new Float32Array(10), sampleRate: 48_000 }));

    expect(view.byteLength).toBe(84);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48_000);
    expect(view.getUint32(40, true)).toBe(40);
  });
});
