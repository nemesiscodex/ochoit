import { describe, expect, it } from "vitest";

import { getInitialParams } from "../src/machine";
import { nes } from "../src/machines/nes";
import { mixLevels, NES_CLOCK_HZ, noisePeriods } from "../src/machines/nes/apu";
import { decodeDpcm, DPCM_MAX_BYTES, encodeDpcm } from "../src/machines/nes/dpcm";
import { centsBetween, midiToHz } from "../src/pitch";
import { measureHz, renderCore, rms, SAMPLE_RATE, toneLevel } from "./audio";

const voices = nes.spec.voices;

function playNote(voice: number, pitch: number, params: Record<string, number> = {}, seconds = 0.5) {
  const core = nes.createCore(SAMPLE_RATE);
  core.noteOn(voice, pitch, { ...getInitialParams(voices[voice]!), ...params });
  return renderCore(core, seconds, nes.spec.tickHz, voices.length);
}

describe("NES sound chip", () => {
  it.each([
    [0, 69],
    [1, 69],
    [2, 69],
    [0, 33],
    [2, 21],
  ])("plays voice %i note %i at the pitch its timer gives", (voice, pitch) => {
    const { scopes } = playNote(voice, pitch, {}, 1);
    const tuning = nes.tuning(voices[voice]!.id, pitch)!;

    expect(Math.abs(centsBetween(measureHz(scopes[voice]!.subarray(4000)), tuning.hz))).toBeLessThan(1);
    expect(Math.abs(tuning.cents)).toBeLessThan(5);
  });

  it("goes out of tune at the top, where the timer steps are coarse", () => {
    expect(Math.abs(nes.tuning("pulse1", 107)!.cents)).toBeGreaterThan(5);
  });

  it.each([
    [0, 0.125],
    [1, 0.25],
    [2, 0.5],
    [3, 0.75],
  ])("duty %i stays high %d of the time", (duty, share) => {
    const { scopes } = playNote(0, 57, { duty });
    const wave = scopes[0]!.subarray(4000);

    expect(wave.filter((value) => value > 0).length / wave.length).toBeCloseTo(share, 1);
  });

  it("fades one volume step every few frames until silent", () => {
    const { scopes } = playNote(0, 69, { volume: 10, fade: 2 });
    const peakAt = (seconds: number) =>
      Math.max(...scopes[0]!.subarray(seconds * SAMPLE_RATE, (seconds + 0.01) * SAMPLE_RATE)) * 15;

    expect(peakAt(0)).toBeCloseTo(10);
    expect(peakAt(10 / nes.spec.tickHz + 0.002)).toBeCloseTo(5);
    expect(peakAt(0.4)).toBe(0);
  });

  it("bends the pitch with the hardware sweep, up for positive and down for negative", () => {
    const hzAt = (sweep: number) =>
      measureHz(playNote(0, 57, { sweep, sweepRate: 7 }, 0.4).scopes[0]!.subarray(0.2 * SAMPLE_RATE));

    expect(hzAt(5)).toBeGreaterThan(midiToHz(57) * 1.03);
    expect(hzAt(-5)).toBeLessThan(midiToHz(57) * 0.97);
  });

  it("repeats short noise every 93 steps and never repeats long noise that fast", () => {
    // Row 8 is noise period 7.
    const lag = Math.round((93 * noisePeriods[7] * SAMPLE_RATE) / NES_CLOCK_HZ);
    const similarity = (mode: number) => {
      const wave = playNote(3, 8, { mode, fade: 0 }).scopes[3]!.subarray(4000, 20_000);
      const same = wave.subarray(lag).filter((value, index) => value === wave[index]).length;
      return same / (wave.length - lag);
    };

    expect(similarity(1)).toBeGreaterThan(0.9);
    expect(similarity(0)).toBeLessThan(0.7);
  });

  it("holds the triangle at its last level when it stops, so it does not click", () => {
    const core = nes.createCore(SAMPLE_RATE);
    core.noteOn(2, 45, {});
    renderCore(core, 0.2, nes.spec.tickHz, 5);
    core.noteOff(2);
    renderCore(core, 0.05, nes.spec.tickHz, 5);
    const { scopes } = renderCore(core, 0.1, nes.spec.tickHz, 5);

    expect(new Set(scopes[2]).size).toBe(1);
  });

  it("makes the triangle quieter while a sample holds a high level", () => {
    expect(mixLevels(0, 0, 15, 0, 127) - mixLevels(0, 0, 0, 0, 127)).toBeLessThan(mixLevels(0, 0, 15, 0, 0) * 0.8);
  });

  it("keeps aliasing at least 50 dB under a high pulse note", () => {
    const { left } = playNote(0, 103, { duty: 2, volume: 15 }, 0.4);
    const wave = left.subarray(4000);
    const hz = nes.tuning("pulse1", 103)!.hz;
    // The 11th harmonic would fold back here if the staircase were sampled directly.
    const folded = SAMPLE_RATE - 11 * hz;

    expect(20 * Math.log10(toneLevel(wave, folded) / toneLevel(wave, hz))).toBeLessThan(-50);
  });

  it("falls silent when a pulse note ends", () => {
    const core = nes.createCore(SAMPLE_RATE);
    core.noteOn(0, 69, { volume: 15, duty: 2 });
    renderCore(core, 0.1, nes.spec.tickHz, 5);
    core.noteOff(0);
    renderCore(core, 0.1, nes.spec.tickHz, 5);

    expect(rms(renderCore(core, 0.1, nes.spec.tickHz, 5).left)).toBeLessThan(0.001);
  });

  it("silences a muted voice in the mix but keeps its scope moving", () => {
    const core = nes.createCore(SAMPLE_RATE);
    core.setMuted(1);
    core.noteOn(0, 69, { volume: 15, duty: 2 });
    renderCore(core, 0.1, nes.spec.tickHz, 5);
    const { left, scopes } = renderCore(core, 0.1, nes.spec.tickHz, 5);

    expect(rms(left)).toBeLessThan(0.001);
    expect(rms(scopes[0]!)).toBeGreaterThan(0.1);
  });
});

describe("NES samples", () => {
  const tone = Float32Array.from({ length: 11_025 }, (_, index) => Math.sin((2 * Math.PI * 300 * index) / 22_050));

  it("turns a recording into 1-bit steps that still carry its pitch", () => {
    const sample = encodeDpcm("tone", tone, 22_050);
    const decoded = decodeDpcm(sample.bytes);
    const crossings = decoded
      .subarray(0, 8000)
      .reduce((count, value, index) => count + (index > 0 && value >= 0 && decoded[index - 1]! < 0 ? 1 : 0), 0);

    expect(sample.rate).toBe(15);
    expect(crossings / (8000 / nes.spec.banks.samples!.rates[15]!)).toBeCloseTo(300, -2);
  });

  it("drops to a slower rate when the sound is long, and never passes the size limit", () => {
    const long = encodeDpcm("long", new Float32Array(22_050 * 3).fill(0.5), 22_050);

    expect(long.rate).toBeLessThan(15);
    expect(long.bytes.length).toBeLessThanOrEqual(DPCM_MAX_BYTES);
    expect(long.bytes.length % 16).toBe(1);
  });

  it("plays the clip once and then stops on its own", () => {
    const core = nes.createCore(SAMPLE_RATE);
    core.loadBanks({ samples: [encodeDpcm("tone", tone, 22_050)], waves: [] });
    core.noteOn(4, 15, { sample: 0 });
    const { scopes } = renderCore(core, 0.8, nes.spec.tickHz, 5);

    expect(new Set(scopes[4]!.subarray(0.1 * SAMPLE_RATE, 0.3 * SAMPLE_RATE)).size).toBeGreaterThan(20);
    expect(new Set(scopes[4]!.subarray(0.6 * SAMPLE_RATE)).size).toBe(1);
  });
});
