import { describe, expect, it } from "vitest";

import { getInitialParams, type WaveSlot } from "../src/machine";
import { gameBoy } from "../src/machines/gameboy";
import { ApuDmg } from "../src/machines/gameboy/apu";
import { centsBetween, midiToHz } from "../src/pitch";
import { measureHz, renderCore, rms, SAMPLE_RATE } from "./audio";

const voices = gameBoy.spec.voices;
const [PULSE1, PULSE2, WAVE, NOISE] = [0, 1, 2, 3];

const square: WaveSlot = { name: "Square", points: Array.from({ length: 32 }, (_, index) => (index < 16 ? 0 : 12)) };
const scramble: WaveSlot = {
  name: "Scramble",
  points: [
    3, 9, 14, 1, 7, 12, 0, 15, 5, 10, 2, 13, 8, 4, 11, 6, 15, 0, 6, 11, 1, 14, 9, 3, 12, 7, 13, 2, 10, 5, 4, 8,
  ],
};

function createCore() {
  const core = gameBoy.createCore(SAMPLE_RATE);
  core.loadBanks({ samples: [], waves: [square, scramble] });
  return core;
}

type Core = ReturnType<typeof createCore>;

function start(core: Core, voice: number, pitch: number, params: Record<string, number> = {}) {
  core.noteOn(voice, pitch, { ...getInitialParams(voices[voice]!), ...params });
}

function listen(core: Core, seconds: number) {
  return renderCore(core, seconds, gameBoy.spec.tickHz, voices.length);
}

function playNote(voice: number, pitch: number, params: Record<string, number> = {}, seconds = 0.5) {
  const core = createCore();
  start(core, voice, pitch, params);
  return listen(core, seconds);
}

function slice(samples: Float32Array, from: number, to: number) {
  return samples.subarray(Math.round(from * SAMPLE_RATE), Math.round(to * SAMPLE_RATE));
}

function peak(samples: Float32Array) {
  return samples.reduce((highest, value) => Math.max(highest, Math.abs(value)), 0);
}

/** When a voice last made a sound, in seconds. */
function getEnd(scope: Float32Array) {
  return (scope.findLastIndex((value) => value > 0) + 1) / SAMPLE_RATE;
}

describe("Game Boy pitch", () => {
  it.each([PULSE1, PULSE2, WAVE])("plays A4 on voice %i within 5 cents of 440 Hz", (voice) => {
    const { left } = playNote(voice, 69, {}, 1);

    expect(Math.abs(centsBetween(measureHz(slice(left, 0.2, 1)), 440))).toBeLessThan(5);
  });

  it.each([
    [PULSE1, 36],
    [PULSE1, 107],
    [PULSE2, 36],
    [PULSE2, 107],
    [WAVE, 24],
    [WAVE, 95],
  ])("plays voice %i in tune at the end of its range, note %i", (voice, pitch) => {
    const hz = measureHz(slice(playNote(voice, pitch, {}, 1).left, 0.2, 1));

    expect(Math.abs(centsBetween(hz, gameBoy.tuning(voices[voice]!.id, pitch)!.hz))).toBeLessThan(1);
    expect(Math.abs(centsBetween(hz, midiToHz(pitch)))).toBeLessThan(10);
  });

  it("follows the pitch wheel", () => {
    const core = createCore();
    core.bend(WAVE, 2);
    start(core, WAVE, 69);

    expect(Math.abs(centsBetween(measureHz(slice(listen(core, 1).left, 0.2, 1)), midiToHz(71)))).toBeLessThan(5);
  });

  it("has no tuning for noise", () => {
    expect(gameBoy.tuning("noise", 0)).toBeNull();
  });
});

describe("Game Boy sweep", () => {
  it("bends a falling note by the chip's own steps", () => {
    // A3 is period 1452. One bend takes away an eighth of it, and comes after 7 ticks of 128 Hz.
    const { left } = playNote(PULSE1, 57, { sweep: -3, sweepRate: 7 }, 0.2);
    const bent = 131_072 / (2048 - (1452 - 181));

    expect(Math.abs(centsBetween(measureHz(slice(left, 0.06, 0.1)), bent))).toBeLessThan(5);
  });

  it("silences a rising note when the pitch overflows", () => {
    // From 1452, a sixteenth at a time: 1542, 1638, 1740, 1848, 1963, and the next would pass 2047.
    const { left, scopes } = playNote(PULSE1, 57, { sweep: 4, sweepRate: 4 });
    const end = getEnd(scopes[PULSE1]!);

    expect(measureHz(slice(left, 0.1, 0.12))).toBeGreaterThan(400);
    expect(end).toBeGreaterThan(19 / 128 - 0.002);
    expect(end).toBeLessThan(20 / 128 + 0.002);
    expect(peak(slice(left, 0.3, 0.5))).toBeLessThan(1e-4);
  });
});

describe("Game Boy volume", () => {
  it.each([PULSE1, PULSE2, NOISE])("fades voice %i to silence when the hardware envelope runs out", (voice) => {
    const { left, scopes } = playNote(voice, voice === NOISE ? 24 : 69, { volume: 12, envelope: -3 }, 0.8);
    const end = getEnd(scopes[voice]!);

    // 12 steps of 3 ticks at 64 Hz. The first tick can come up to a whole tick early.
    expect(end).toBeGreaterThan(35 / 64 - 0.005);
    expect(end).toBeLessThan(36 / 64 + 0.005);
    expect(peak(slice(left, 0.7, 0.8))).toBeLessThan(1e-4);
  });

  it("swells to full volume and stays there", () => {
    const { scopes } = playNote(PULSE2, 69, { volume: 5, envelope: 2 }, 0.8);
    const levelAt = (seconds: number) => peak(slice(scopes[PULSE2]!, seconds, seconds + 0.01)) * 15;

    expect(levelAt(0)).toBeCloseTo(5);
    expect(levelAt(9 / 32 - 0.025)).toBeLessThan(15);
    expect(levelAt(10 / 32)).toBeCloseTo(15);
    expect(levelAt(0.7)).toBeCloseTo(15);
  });

  it("holds the volume with no envelope", () => {
    const { left } = playNote(PULSE1, 69, { volume: 9, envelope: 0 }, 1);

    expect(rms(slice(left, 0.8, 1)) / rms(slice(left, 0.2, 0.4))).toBeCloseTo(1, 2);
  });

  it("keeps fading while the pitch moves", () => {
    const { scopes } = playNote(PULSE1, 60, { volume: 12, envelope: -1, arp: 2 });

    expect(getEnd(scopes[PULSE1]!)).toBeLessThan(12 / 64 + 0.005);
  });

  it("halves the wave voice at each lower level", () => {
    const loudness = (level: number) => rms(slice(playNote(WAVE, 57, { level }).left, 0.2, 0.5));

    expect(loudness(2) / loudness(1)).toBeCloseTo(0.5, 2);
    expect(loudness(3) / loudness(1)).toBeCloseTo(0.25, 2);
  });
});

describe("Game Boy waves", () => {
  it.each([
    [0, 0.125],
    [1, 0.25],
    [2, 0.5],
    [3, 0.75],
  ])("duty %i stays high %d of the time", (duty, share) => {
    const wave = slice(playNote(PULSE2, 57, { duty }).scopes[PULSE2]!, 0.1, 0.5);

    expect(wave.filter((value) => value > 0).length / wave.length).toBeCloseTo(share, 2);
  });

  it("switches a sounding wave voice to another drawn wave and plays its points in order", () => {
    const core = createCore();
    start(core, WAVE, 24, { wave: 0 });
    listen(core, 0.1);
    start(core, WAVE, 24, { wave: 1 });
    const scope = listen(core, 0.1).scopes[WAVE]!;
    const samplesPerPoint = SAMPLE_RATE / gameBoy.tuning("wave", 24)!.hz / 32;
    // The chip skips the first point until the wave comes round again.
    const heard = Array.from({ length: 32 }, (_, index) =>
      Math.round(scope[Math.round((index + 1.5) * samplesPerPoint)]! * 15),
    );

    expect(heard).toEqual([...scramble.points.slice(1), scramble.points[0]]);
  });

  // Row 20 runs at 262144 / 7 / 2^2 steps a second.
  const samplesPerStep = SAMPLE_RATE / (262_144 / 28);

  function similarity(mode: number, steps: number) {
    const lag = Math.round(steps * samplesPerStep);
    const wave = playNote(NOISE, 20, { mode, envelope: 0 }, 4).scopes[NOISE]!;
    const length = SAMPLE_RATE / 4;
    const same = wave.subarray(lag, lag + length).filter((value, index) => value === wave[index]).length;
    return same / length;
  }

  it("repeats short noise every 127 steps", () => {
    expect(similarity(1, 127)).toBeGreaterThan(0.9);
    expect(similarity(1, 64)).toBeLessThan(0.7);
  });

  it("repeats long noise only after 32767 steps", () => {
    expect(similarity(0, 127)).toBeLessThan(0.7);
    expect(similarity(0, 32_767)).toBeGreaterThan(0.9);
  });
});

describe("Game Boy output", () => {
  it.each([PULSE1, PULSE2, WAVE, NOISE])("puts voice %i on one side only", (voice) => {
    const pitch = voice === NOISE ? 20 : 57;
    const settled = (pan: number) => {
      const { left, right } = playNote(voice, pitch, { pan, envelope: 0 });
      return { left: rms(slice(left, 0.2, 0.5)), right: rms(slice(right, 0.2, 0.5)) };
    };
    const both = settled(1);

    expect(both.left).toBeGreaterThan(0.01);
    expect(both.right).toBeCloseTo(both.left);
    expect(settled(0).left).toBeCloseTo(both.left);
    expect(settled(0).right).toBeLessThan(1e-6);
    expect(settled(2).left).toBeLessThan(1e-6);
    expect(settled(2).right).toBeCloseTo(both.right);
  });

  it("is silent before the first note", () => {
    expect(peak(listen(createCore(), 0.1).left)).toBeLessThan(1e-6);
  });

  it.each([PULSE1, PULSE2, WAVE, NOISE])("stops voice %i without a pop louder than the note", (voice) => {
    const core = createCore();
    start(core, voice, voice === NOISE ? 20 : 57, { volume: 3, envelope: 0 });
    const note = listen(core, 0.2).left;
    core.noteOff(voice);
    const { left } = listen(core, 0.3);

    expect(peak(left)).toBeLessThan(peak(note));
    expect(peak(slice(left, 0.1, 0.3))).toBeLessThan(1e-4);
  });

  it("makes no sound when a note that already faded out is released", () => {
    const core = createCore();
    start(core, PULSE1, 69, { volume: 12, envelope: -1 });
    listen(core, 0.5);
    core.noteOff(PULSE1);

    expect(peak(listen(core, 0.1).left)).toBeLessThan(1e-4);
  });

  it("silences a muted voice in the mix but keeps its scope moving", () => {
    const core = createCore();
    core.setMuted(1 << PULSE1);
    start(core, PULSE1, 69);
    const { left, scopes } = listen(core, 0.1);

    expect(peak(left)).toBeLessThan(1e-6);
    expect(peak(scopes[PULSE1]!)).toBeCloseTo(12 / 15);
  });
});

describe("DMG sound registers", () => {
  function createApu() {
    const apu = new ApuDmg(SAMPLE_RATE);
    apu.write(0xff26, 0x80);
    apu.write(0xff24, 0x77);
    apu.write(0xff25, 0xff);
    return apu;
  }

  function run(apu: ApuDmg, seconds: number) {
    const length = Math.round(seconds * SAMPLE_RATE);
    const [left, right, ...scopes] = Array.from({ length: 6 }, () => new Float32Array(length));
    apu.render(left!, right!, scopes, 0, length);
    return scopes;
  }

  it("cuts a voice off when its length timer ends", () => {
    const apu = createApu();
    apu.write(0xff16, 0x80 | (64 - 16));
    apu.write(0xff17, 0xf0);
    apu.write(0xff18, 0x00);
    apu.write(0xff19, 0xc7);
    expect(apu.registers[0x16]).toBe(0x82);
    const end = getEnd(run(apu, 0.2)[PULSE2]!);

    // 16 ticks at 256 Hz, the first of them up to a tick early, and the wave may end on a low step.
    expect(end).toBeGreaterThan(15 / 256 - 0.001);
    expect(end).toBeLessThan(16 / 256);
    expect(apu.registers[0x16]).toBe(0x80);
  });

  it("does not start a voice whose DAC is off", () => {
    const apu = createApu();
    apu.write(0xff17, 0x07);
    apu.write(0xff19, 0x87);

    expect(apu.registers[0x16]).toBe(0x80);
  });

  it("ignores wave memory writes while the wave voice plays", () => {
    const apu = createApu();
    apu.write(0xff30, 0x12);
    apu.write(0xff1a, 0x80);
    apu.write(0xff1e, 0x80);
    apu.write(0xff30, 0x34);
    expect(apu.registers[0x20]).toBe(0x12);

    apu.write(0xff1a, 0x00);
    apu.write(0xff30, 0x34);
    expect(apu.registers[0x20]).toBe(0x34);
  });

  it("writes each swept pitch back to the pitch registers", () => {
    const apu = createApu();
    apu.write(0xff10, 0x19);
    apu.write(0xff12, 0xf0);
    apu.write(0xff13, 0x00);
    apu.write(0xff14, 0x84);
    run(apu, 0.01);

    // 1024 less half of itself.
    expect(((apu.registers[0x04]! & 7) << 8) | apu.registers[0x03]!).toBe(512);
  });

  it("clears everything but the wave memory when switched off, and ignores writes until it is back on", () => {
    const apu = createApu();
    apu.write(0xff30, 0x12);
    apu.write(0xff17, 0xf0);
    apu.write(0xff19, 0x87);
    apu.write(0xff26, 0x00);
    apu.write(0xff17, 0xf0);

    expect([...apu.registers.subarray(0, 0x20)].every((value) => value === 0)).toBe(true);
    expect(apu.registers[0x20]).toBe(0x12);
  });
});
