import type { MachineCore } from "../src/machine";

export const SAMPLE_RATE = 48_000;

/** Renders a core for a while, running its driver once per frame as the player does. */
export function renderCore(core: MachineCore, seconds: number, tickHz: number, voiceCount: number) {
  const length = Math.round(seconds * SAMPLE_RATE);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const scopes = Array.from({ length: voiceCount }, () => new Float32Array(length));
  const samplesPerTick = SAMPLE_RATE / tickHz;

  for (let tick = 0; tick * samplesPerTick < length; tick += 1) {
    const from = Math.round(tick * samplesPerTick);
    core.render(left, right, scopes, from, Math.min(length, Math.round((tick + 1) * samplesPerTick)));
    core.tick();
  }

  return { left, right, scopes };
}

/** The pitch of a steady tone, from its rising crossings of the midpoint. */
export function measureHz(samples: Float32Array) {
  let low = Infinity;
  let high = -Infinity;
  samples.forEach((value) => {
    low = Math.min(low, value);
    high = Math.max(high, value);
  });
  const middle = (low + high) / 2;
  const crossings: number[] = [];

  for (let index = 1; index < samples.length; index += 1) {
    const before = samples[index - 1]! - middle;
    const after = samples[index]! - middle;

    if (before < 0 && after >= 0) {
      crossings.push(index - 1 + before / (before - after));
    }
  }

  return ((crossings.length - 1) * SAMPLE_RATE) / (crossings.at(-1)! - crossings[0]!);
}

export function rms(samples: Float32Array) {
  return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
}

/** Loudness of one frequency, by the Goertzel algorithm. */
export function toneLevel(samples: Float32Array, hz: number) {
  const coefficient = 2 * Math.cos((2 * Math.PI * hz) / SAMPLE_RATE);
  let previous = 0;
  let beforePrevious = 0;

  samples.forEach((value, index) => {
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / samples.length);
    const next = value * window + coefficient * previous - beforePrevious;
    beforePrevious = previous;
    previous = next;
  });

  return (
    (Math.sqrt(previous ** 2 + beforePrevious ** 2 - coefficient * previous * beforePrevious) * 4) / samples.length
  );
}
