const phaseCount = 64;
const tapCount = 24;
const capacity = 256;

const kernel = createKernel();

/**
 * Turns the chip's instant level changes into audio without aliasing. A chip output is a staircase, so each step is
 * added as a band-limited impulse at its exact time, and reading integrates the impulses back into steps.
 */
export class BlipBuffer {
  private readonly impulses = new Float64Array(capacity);
  private cursor = 0;
  private level = 0;

  /** `offset` is the time of the change, in output samples after the next sample to be read. Must be under 200. */
  add(offset: number, delta: number) {
    const whole = Math.floor(offset);
    const phase = Math.floor((offset - whole) * phaseCount) * tapCount;
    const start = this.cursor + whole;

    for (let tap = 0; tap < tapCount; tap += 1) {
      const index = (start + tap) % capacity;
      this.impulses[index] = this.impulses[index]! + kernel[phase + tap]! * delta;
    }
  }

  read() {
    this.level += this.impulses[this.cursor]!;
    this.impulses[this.cursor] = 0;
    this.cursor = (this.cursor + 1) % capacity;
    return this.level;
  }
}

function createKernel() {
  const table = new Float64Array(phaseCount * tapCount);
  const cutoff = 0.9;

  for (let phase = 0; phase < phaseCount; phase += 1) {
    const center = tapCount / 2 - 1 + phase / phaseCount;
    let sum = 0;

    for (let tap = 0; tap < tapCount; tap += 1) {
      const x = tap - center;
      const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
      const windowPosition = (x + tapCount / 2) / tapCount;
      const blackman =
        windowPosition <= 0 || windowPosition >= 1
          ? 0
          : 0.42 - 0.5 * Math.cos(2 * Math.PI * windowPosition) + 0.08 * Math.cos(4 * Math.PI * windowPosition);
      table[phase * tapCount + tap] = sinc * blackman;
      sum += sinc * blackman;
    }

    // Every phase must add up to exactly one, or repeated steps would drift the output level.
    for (let tap = 0; tap < tapCount; tap += 1) {
      table[phase * tapCount + tap] = table[phase * tapCount + tap]! / sum;
    }
  }

  return table;
}
