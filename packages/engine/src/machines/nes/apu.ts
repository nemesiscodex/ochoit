import { BlipBuffer } from "../../dsp/blip-buffer";
import { OnePoleHighpass, OnePoleLowpass, runFilters, type Filter } from "../../dsp/filters";

export const NES_CLOCK_HZ = 1_789_773;

// The CPU cycles between output changes for each noise period and each sample rate, from the NTSC 2A03.
export const noisePeriods = [4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068] as const;
export const dmcPeriods = [428, 380, 340, 320, 286, 254, 226, 214, 190, 160, 142, 128, 106, 84, 72, 54] as const;

const lengthTable = [
  10, 254, 20, 2, 40, 4, 80, 6, 160, 8, 60, 10, 14, 12, 26, 14, 12, 16, 24, 18, 48, 20, 96, 22, 192, 24, 72, 26, 16, 28,
  32, 30,
] as const;

export const dutyPatterns = [
  [0, 1, 0, 0, 0, 0, 0, 0],
  [0, 1, 1, 0, 0, 0, 0, 0],
  [0, 1, 1, 1, 1, 0, 0, 0],
  [1, 0, 0, 1, 1, 1, 1, 1],
] as const;

const triangleSteps = [
  15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
] as const;

// The frame sequencer runs on fixed CPU cycles. Every step clocks envelopes, every second one also clocks lengths.
const frameSequence = [
  { cycles: 7457, half: false },
  { cycles: 7456, half: true },
  { cycles: 7458, half: false },
  { cycles: 7459, half: true },
] as const;

class Envelope {
  start = false;
  loop = false;
  constant = false;
  period = 0;
  private divider = 0;
  private decay = 0;

  write(value: number) {
    this.loop = (value & 0x20) !== 0;
    this.constant = (value & 0x10) !== 0;
    this.period = value & 0x0f;
  }

  clock() {
    if (this.start) {
      this.start = false;
      this.decay = 15;
      this.divider = this.period;
      return;
    }

    if (this.divider > 0) {
      this.divider -= 1;
      return;
    }

    this.divider = this.period;

    if (this.decay > 0) {
      this.decay -= 1;
    } else if (this.loop) {
      this.decay = 15;
    }
  }

  get volume() {
    return this.constant ? this.period : this.decay;
  }
}

class LengthCounter {
  value = 0;
  halt = false;
  enabled = false;

  load(index: number) {
    if (this.enabled) {
      this.value = lengthTable[index]!;
    }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;

    if (!enabled) {
      this.value = 0;
    }
  }

  clock() {
    if (!this.halt && this.value > 0) {
      this.value -= 1;
    }
  }
}

class Pulse {
  readonly envelope = new Envelope();
  readonly length = new LengthCounter();
  countdown = 2;
  private timer = 0;
  private duty = 0;
  private step = 0;
  private sweepEnabled = false;
  private sweepNegate = false;
  private sweepPeriod = 0;
  private sweepShift = 0;
  private sweepDivider = 0;
  private sweepReload = false;

  // Pulse 1 negates its sweep with one's complement, so it lands one lower than pulse 2.
  constructor(private readonly negateOffset: 0 | 1) {}

  write(register: number, value: number) {
    switch (register) {
      case 0:
        this.duty = value >> 6;
        this.length.halt = (value & 0x20) !== 0;
        this.envelope.write(value);
        return;
      case 1:
        this.sweepEnabled = (value & 0x80) !== 0;
        this.sweepPeriod = (value >> 4) & 7;
        this.sweepNegate = (value & 0x08) !== 0;
        this.sweepShift = value & 7;
        this.sweepReload = true;
        return;
      case 2:
        this.timer = (this.timer & 0x700) | value;
        return;
      default:
        this.timer = (this.timer & 0xff) | ((value & 7) << 8);
        this.length.load(value >> 3);
        this.envelope.start = true;
        this.step = 0;
    }
  }

  private get sweepTarget() {
    const change = this.timer >> this.sweepShift;
    return this.sweepNegate ? Math.max(0, this.timer - change - this.negateOffset) : this.timer + change;
  }

  private get silencedByTimer() {
    return this.timer < 8 || this.sweepTarget > 0x7ff;
  }

  clockSweep() {
    if (this.sweepDivider === 0 && this.sweepEnabled && this.sweepShift > 0 && !this.silencedByTimer) {
      this.timer = this.sweepTarget;
    }

    if (this.sweepDivider === 0 || this.sweepReload) {
      this.sweepDivider = this.sweepPeriod;
      this.sweepReload = false;
    } else {
      this.sweepDivider -= 1;
    }
  }

  clockTimer() {
    this.countdown = 2 * (this.timer + 1);
    this.step = (this.step + 1) & 7;
  }

  get output() {
    if (this.length.value === 0 || this.silencedByTimer) {
      return 0;
    }

    return dutyPatterns[this.duty]![this.step] === 1 ? this.envelope.volume : 0;
  }
}

class Triangle {
  readonly length = new LengthCounter();
  countdown = 1;
  private timer = 0;
  private step = 0;
  private linear = 0;
  private linearLoad = 0;
  private linearReload = false;

  write(register: number, value: number) {
    switch (register) {
      case 0:
        this.length.halt = (value & 0x80) !== 0;
        this.linearLoad = value & 0x7f;
        return;
      case 2:
        this.timer = (this.timer & 0x700) | value;
        return;
      case 3:
        this.timer = (this.timer & 0xff) | ((value & 7) << 8);
        this.length.load(value >> 3);
        this.linearReload = true;
    }
  }

  clockLinear() {
    if (this.linearReload) {
      this.linear = this.linearLoad;
    } else if (this.linear > 0) {
      this.linear -= 1;
    }

    if (!this.length.halt) {
      this.linearReload = false;
    }
  }

  clockTimer() {
    this.countdown = this.timer + 1;

    // Below a timer of 2 the tone is ultrasonic. Holding the step gives the same silence without the cost.
    if (this.length.value > 0 && this.linear > 0 && this.timer >= 2) {
      this.step = (this.step + 1) & 31;
    }

    if (this.timer < 2) {
      this.countdown = 256;
    }
  }

  // A stopped triangle holds its last level, which is why it never clicks off.
  get output() {
    return triangleSteps[this.step]!;
  }
}

class Noise {
  readonly envelope = new Envelope();
  readonly length = new LengthCounter();
  countdown = 4;
  private period = 0;
  private shortMode = false;
  private shift = 1;

  write(register: number, value: number) {
    switch (register) {
      case 0:
        this.length.halt = (value & 0x20) !== 0;
        this.envelope.write(value);
        return;
      case 2:
        this.shortMode = (value & 0x80) !== 0;
        this.period = value & 0x0f;
        return;
      case 3:
        this.length.load(value >> 3);
        this.envelope.start = true;
    }
  }

  clockTimer() {
    this.countdown = noisePeriods[this.period]!;
    const feedback = (this.shift & 1) ^ ((this.shift >> (this.shortMode ? 6 : 1)) & 1);
    this.shift = (this.shift >> 1) | (feedback << 14);
  }

  get output() {
    return this.length.value === 0 || (this.shift & 1) === 1 ? 0 : this.envelope.volume;
  }
}

class DeltaModulation {
  countdown: number = dmcPeriods[0];
  output = 0;
  private rate = 0;
  private loop = false;
  private addressLoad = 0;
  private lengthLoad = 1;
  private address = 0;
  private bytesLeft = 0;
  private buffer: number | null = null;
  private shift = 0;
  private bitsLeft = 8;
  private silent = true;

  constructor(private readonly memory: Uint8Array) {}

  write(register: number, value: number) {
    switch (register) {
      case 0:
        this.loop = (value & 0x40) !== 0;
        this.rate = value & 0x0f;
        return;
      case 1:
        this.output = value & 0x7f;
        return;
      case 2:
        this.addressLoad = value * 64;
        return;
      case 3:
        this.lengthLoad = value * 16 + 1;
    }
  }

  setEnabled(enabled: boolean) {
    if (!enabled) {
      this.bytesLeft = 0;
    } else if (this.bytesLeft === 0) {
      this.restart();
      this.fetch();
    }
  }

  get active() {
    return this.bytesLeft > 0;
  }

  private restart() {
    this.address = this.addressLoad;
    this.bytesLeft = this.lengthLoad;
  }

  private fetch() {
    if (this.buffer !== null || this.bytesLeft === 0) {
      return;
    }

    this.buffer = this.memory[this.address % this.memory.length]!;
    this.address += 1;
    this.bytesLeft -= 1;

    if (this.bytesLeft === 0 && this.loop) {
      this.restart();
    }
  }

  clockTimer() {
    this.countdown = dmcPeriods[this.rate]!;

    if (!this.silent) {
      const next = this.output + ((this.shift & 1) === 1 ? 2 : -2);

      if (next >= 0 && next <= 127) {
        this.output = next;
      }
    }

    this.shift >>= 1;
    this.bitsLeft -= 1;

    if (this.bitsLeft === 0) {
      this.bitsLeft = 8;
      this.silent = this.buffer === null;

      if (this.buffer !== null) {
        this.shift = this.buffer;
        this.buffer = null;
        this.fetch();
      }
    }
  }
}

/** Sample memory the 2A03 can address, $C000 to $FFFF. */
export const DMC_MEMORY_BYTES = 16_384;

/** The NTSC 2A03 sound unit, driven only through its registers. */
export class Apu2A03 {
  readonly registers = new Uint8Array(0x18);
  readonly sampleMemory = new Uint8Array(DMC_MEMORY_BYTES);
  private readonly pulse1 = new Pulse(1);
  private readonly pulse2 = new Pulse(0);
  private readonly triangle = new Triangle();
  private readonly noise = new Noise();
  private readonly dmc = new DeltaModulation(this.sampleMemory);
  private readonly blip = new BlipBuffer();
  private readonly filters: readonly Filter[];
  private readonly cyclesPerSample: number;
  private readonly levels: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  private muted = 0;
  private mixed = 0;
  private frameStep = 0;
  private frameCountdown: number = frameSequence[0].cycles;
  /** Cycles already run past the start of the next output sample. */
  private overrun = 0;

  constructor(sampleRate: number) {
    this.cyclesPerSample = NES_CLOCK_HZ / sampleRate;
    // The console's own output stage.
    this.filters = [
      new OnePoleHighpass(90, sampleRate),
      new OnePoleHighpass(440, sampleRate),
      new OnePoleLowpass(14_000, sampleRate),
    ];
  }

  setMuted(mask: number) {
    this.muted = mask;
  }

  /** `address` is $4000 to $4017. */
  write(address: number, value: number) {
    const register = address - 0x4000;
    this.registers[register] = value;

    if (register < 0x04) {
      this.pulse1.write(register, value);
    } else if (register < 0x08) {
      this.pulse2.write(register - 0x04, value);
    } else if (register < 0x0c) {
      this.triangle.write(register - 0x08, value);
    } else if (register < 0x10) {
      this.noise.write(register - 0x0c, value);
    } else if (register < 0x14) {
      this.dmc.write(register - 0x10, value);
    } else if (register === 0x15) {
      this.pulse1.length.setEnabled((value & 0x01) !== 0);
      this.pulse2.length.setEnabled((value & 0x02) !== 0);
      this.triangle.length.setEnabled((value & 0x04) !== 0);
      this.noise.length.setEnabled((value & 0x08) !== 0);
      this.dmc.setEnabled((value & 0x10) !== 0);
    }
  }

  get samplePlaying() {
    return this.dmc.active;
  }

  render(output: Float32Array, scopes: readonly Float32Array[], from: number, to: number) {
    for (let index = from; index < to; index += 1) {
      this.runSample();
      output[index] = runFilters(this.filters, this.blip.read());

      for (let voice = 0; voice < 5; voice += 1) {
        scopes[voice]![index] = this.levels[voice]! / (voice === 4 ? 127 : 15);
      }
    }
  }

  private runSample() {
    let time = this.overrun;

    while (time < this.cyclesPerSample) {
      const step = Math.min(
        this.pulse1.countdown,
        this.pulse2.countdown,
        this.triangle.countdown,
        this.noise.countdown,
        this.dmc.countdown,
        this.frameCountdown,
        Math.ceil(this.cyclesPerSample - time),
      );

      time += step;
      this.frameCountdown -= step;

      if ((this.pulse1.countdown -= step) === 0) this.pulse1.clockTimer();
      if ((this.pulse2.countdown -= step) === 0) this.pulse2.clockTimer();
      if ((this.triangle.countdown -= step) === 0) this.triangle.clockTimer();
      if ((this.noise.countdown -= step) === 0) this.noise.clockTimer();
      if ((this.dmc.countdown -= step) === 0) this.dmc.clockTimer();
      if (this.frameCountdown === 0) this.clockFrame();

      this.mix(time / this.cyclesPerSample);
    }

    this.overrun = time - this.cyclesPerSample;
  }

  private clockFrame() {
    const { half } = frameSequence[this.frameStep]!;
    this.frameStep = (this.frameStep + 1) & 3;
    this.frameCountdown = frameSequence[this.frameStep]!.cycles;

    this.pulse1.envelope.clock();
    this.pulse2.envelope.clock();
    this.noise.envelope.clock();
    this.triangle.clockLinear();

    if (half) {
      this.pulse1.length.clock();
      this.pulse2.length.clock();
      this.triangle.length.clock();
      this.noise.length.clock();
      this.pulse1.clockSweep();
      this.pulse2.clockSweep();
    }
  }

  private mix(offset: number) {
    const levels = this.levels;
    const pulse1 = this.pulse1.output;
    const pulse2 = this.pulse2.output;
    const triangle = this.triangle.output;
    const noise = this.noise.output;
    const dmc = this.dmc.output;

    levels[0] = pulse1;
    levels[1] = pulse2;
    levels[2] = triangle;
    levels[3] = noise;
    levels[4] = dmc;

    const muted = this.muted;
    const mixed = mixLevels(
      muted & 1 ? 0 : pulse1,
      muted & 2 ? 0 : pulse2,
      muted & 4 ? 0 : triangle,
      muted & 8 ? 0 : noise,
      muted & 16 ? 0 : dmc,
    );

    if (mixed !== this.mixed) {
      this.blip.add(offset, mixed - this.mixed);
      this.mixed = mixed;
    }
  }
}

/**
 * The 2A03 mixes through resistor ladders, so voices squash each other: a loud sample makes the triangle and noise
 * quieter. Formula from the NESdev wiki.
 */
export function mixLevels(pulse1: number, pulse2: number, triangle: number, noise: number, dmc: number) {
  const pulses = pulse1 + pulse2;
  const rest = triangle / 8227 + noise / 12_241 + dmc / 22_638;

  return (pulses === 0 ? 0 : 95.88 / (8128 / pulses + 100)) + (rest === 0 ? 0 : 159.79 / (1 / rest + 100));
}
