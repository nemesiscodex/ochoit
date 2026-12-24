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

    expect(first).toBeGreaterThan(2 * stepSeconds - 0.018);
    expect(first).toBeLessThan(2 * stepSeconds + 0.018);
    expect(isSounding(scopes[0]!, 3 * stepSeconds)).toBe(true);
    expect(isSounding(scopes[0]!, 4 * stepSeconds + 0.02)).toBe(false);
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

describe("rendering to a file", () => {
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
