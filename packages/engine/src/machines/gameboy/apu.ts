import { BlipBuffer } from "../../dsp/blip-buffer";

export const GAME_BOY_CLOCK_HZ = 4_194_304;

export const dutyPatterns = [
  [0, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0, 1, 1, 1],
  [0, 1, 1, 1, 1, 1, 1, 0],
] as const;

const FRAME_CYCLES = GAME_BOY_CLOCK_HZ / 512;

const frameSequence = [
  { length: true, sweep: false, envelope: false },
  { length: false, sweep: false, envelope: false },
  { length: true, sweep: true, envelope: false },
  { length: false, sweep: false, envelope: false },
  { length: true, sweep: false, envelope: false },
  { length: false, sweep: false, envelope: false },
  { length: true, sweep: true, envelope: false },
  { length: false, sweep: false, envelope: true },
] as const;

// Puts one full-volume pulse at about the loudness of one on the NES.
const OUTPUT_GAIN = 0.06;

const VOICE_COUNT = 4;
const REGISTERS_PER_VOICE = 5;
const VOLUME = 0x14;
const PANNING = 0x15;
const POWER = 0x16;
const WAVE_RAM = 0x20;

/** The envelope and sweep timers count a pace of 0 as 8. */
function getTimerLoad(pace: number) {
  return pace === 0 ? 8 : pace;
}

class Envelope {
  volume = 0;
  private pace = 0;
  private direction: 1 | -1 = -1;
  private timer = 0;

  trigger(value: number) {
    this.volume = value >> 4;
    this.direction = (value & 0x08) !== 0 ? 1 : -1;
    this.pace = value & 7;
    this.timer = getTimerLoad(this.pace);
  }

  clock() {
    this.timer -= 1;

    if (this.timer > 0) {
      return;
    }

    this.timer = getTimerLoad(this.pace);

    if (this.pace > 0) {
      this.volume = Math.min(15, Math.max(0, this.volume + this.direction));
    }
  }
}

/** What all four voices share: an on/off state, a DAC and a length timer. Registers are numbered 0 to 4 in each voice. */
abstract class Channel {
  enabled = false;
  dacOn = false;
  /** Clock cycles until the wave moves on. A voice that is off never does. */
  countdown = Infinity;
  private length = 0;
  private lengthEnabled = false;

  constructor(private readonly maxLength: 64 | 256) {}

  protected abstract readonly cyclesPerStep: number;
  protected abstract readonly level: number;
  protected abstract writeVoice(register: number, value: number): void;
  protected abstract restart(): void;
  protected abstract advance(): void;

  /** The DAC's input, 0 to 15. */
  get output() {
    return this.enabled ? this.level : 0;
  }

  write(register: number, value: number) {
    this.writeVoice(register, value);

    if (!this.dacOn) {
      this.turnOff();
    }

    if (register === 1) {
      this.length = this.maxLength - (value & (this.maxLength - 1));
    } else if (register === 4) {
      this.lengthEnabled = (value & 0x40) !== 0;

      if ((value & 0x80) !== 0) {
        this.trigger();
      }
    }
  }

  clockLength() {
    if (this.lengthEnabled && this.length > 0) {
      this.length -= 1;

      if (this.length === 0) {
        this.turnOff();
      }
    }
  }

  clockWave() {
    this.countdown = this.cyclesPerStep;
    this.advance();
  }

  protected turnOff() {
    this.enabled = false;
    this.countdown = Infinity;
  }

  private trigger() {
    if (this.length === 0) {
      this.length = this.maxLength;
    }

    if (this.dacOn) {
      this.enabled = true;
      this.countdown = this.cyclesPerStep;
    }

    this.restart();
  }
}

class Pulse extends Channel {
  readonly envelope = new Envelope();
  protected period = 0;
  private envelopeRegister = 0;
  private duty = 0;
  private step = 0;

  constructor() {
    super(64);
  }

  protected writeVoice(register: number, value: number) {
    switch (register) {
      case 1:
        this.duty = value >> 6;
        return;
      case 2:
        this.envelopeRegister = value;
        this.dacOn = (value & 0xf8) !== 0;
        return;
      case 3:
        this.period = (this.period & 0x700) | value;
        return;
      case 4:
        this.period = (this.period & 0xff) | ((value & 7) << 8);
    }
  }

  // Unlike the NES, a new note leaves the duty step where it was.
  protected restart() {
    this.envelope.trigger(this.envelopeRegister);
  }

  protected advance() {
    this.step = (this.step + 1) & 7;
  }

  protected get cyclesPerStep() {
    return 4 * (2048 - this.period);
  }

  protected get level() {
    return dutyPatterns[this.duty]![this.step] === 1 ? this.envelope.volume : 0;
  }
}

class SweepPulse extends Pulse {
  private pace = 0;
  private negate = false;
  private shift = 0;
  private active = false;
  private timer = 0;
  private shadow = 0;

  /** `onSweep` receives each new period, which the chip writes back into its own pitch registers. */
  constructor(private readonly onSweep: (period: number) => void) {
    super();
  }

  clockSweep() {
    this.timer -= 1;

    if (this.timer > 0) {
      return;
    }

    this.timer = getTimerLoad(this.pace);

    if (!this.active || this.pace === 0) {
      return;
    }

    const next = this.getNextPeriod();

    if (next !== null && this.shift > 0) {
      this.shadow = next;
      this.period = next;
      this.onSweep(next);
      // The chip checks one bend ahead, so a rising note dies before the bend that would overflow.
      this.getNextPeriod();
    }
  }

  protected override writeVoice(register: number, value: number) {
    if (register === 0) {
      this.pace = (value >> 4) & 7;
      this.negate = (value & 0x08) !== 0;
      this.shift = value & 7;
      return;
    }

    super.writeVoice(register, value);
  }

  protected override restart() {
    super.restart();
    this.shadow = this.period;
    this.timer = getTimerLoad(this.pace);
    this.active = this.pace > 0 || this.shift > 0;

    if (this.shift > 0) {
      this.getNextPeriod();
    }
  }

  /** Null after an overflow, which also turns the voice off. */
  private getNextPeriod() {
    const change = this.shadow >> this.shift;
    const next = this.negate ? this.shadow - change : this.shadow + change;

    if (next > 0x7ff) {
      this.turnOff();
      return null;
    }

    return next;
  }
}

class Wave extends Channel {
  private period = 0;
  private outputLevel = 0;
  private index = 0;
  /** The last point read. A trigger does not clear it, so a new note starts on the old note's last point. */
  private point = 0;

  constructor(private readonly memory: Uint8Array) {
    super(256);
  }

  protected writeVoice(register: number, value: number) {
    switch (register) {
      case 0:
        this.dacOn = (value & 0x80) !== 0;
        return;
      case 2:
        this.outputLevel = (value >> 5) & 3;
        return;
      case 3:
        this.period = (this.period & 0x700) | value;
        return;
      case 4:
        this.period = (this.period & 0xff) | ((value & 7) << 8);
    }
  }

  protected restart() {
    this.index = 0;
  }

  // The chip moves before it reads, so the first point is only heard once the wave has gone round.
  protected advance() {
    this.index = (this.index + 1) & 31;
    const pair = this.memory[this.index >> 1]!;
    this.point = (this.index & 1) === 0 ? pair >> 4 : pair & 0x0f;
  }

  protected get cyclesPerStep() {
    return 2 * (2048 - this.period);
  }

  protected get level() {
    return this.outputLevel === 0 ? 0 : this.point >> (this.outputLevel - 1);
  }
}

class Noise extends Channel {
  readonly envelope = new Envelope();
  private envelopeRegister = 0;
  private clockShift = 0;
  private divisor = 0;
  private shortMode = false;
  private bits = 0;

  constructor() {
    super(64);
  }

  protected writeVoice(register: number, value: number) {
    switch (register) {
      case 2:
        this.envelopeRegister = value;
        this.dacOn = (value & 0xf8) !== 0;
        return;
      case 3:
        this.clockShift = value >> 4;
        this.shortMode = (value & 0x08) !== 0;
        this.divisor = value & 7;
    }
  }

  protected restart() {
    this.envelope.trigger(this.envelopeRegister);
    this.bits = 0;
  }

  protected advance() {
    // The two slowest clock shifts give the random bits no clock at all.
    if (this.clockShift >= 14) {
      return;
    }

    const same = ~(this.bits ^ (this.bits >> 1)) & 1;
    const looped = this.shortMode ? (this.bits & ~0x80) | (same << 7) : this.bits;
    this.bits = (looped | (same << 15)) >> 1;
  }

  protected get cyclesPerStep() {
    return (this.divisor === 0 ? 8 : 16 * this.divisor) << this.clockShift;
  }

  protected get level() {
    return (this.bits & 1) === 1 ? this.envelope.volume : 0;
  }
}

/** One side of the output, with the capacitor that drains any constant level from it. */
class Side {
  private readonly blip = new BlipBuffer();
  private readonly charge: number;
  private capacitor = 0;
  private level = 0;

  constructor(sampleRate: number) {
    this.charge = 0.999958 ** (GAME_BOY_CLOCK_HZ / sampleRate);
  }

  setLevel(offset: number, level: number) {
    if (level !== this.level) {
      this.blip.add(offset, level - this.level);
      this.level = level;
    }
  }

  read(connected: boolean) {
    const input = this.blip.read();

    if (!connected) {
      return 0;
    }

    const output = input - this.capacitor;
    this.capacitor = input - output * this.charge;
    return output;
  }
}

/** The DMG sound unit, driven only through its registers. Behaviour from Pan Docs. */
export class ApuDmg {
  /** $FF10 to $FF3F. The last 16 bytes are the wave memory itself. */
  readonly registers = new Uint8Array(0x30);
  private readonly pulse1 = new SweepPulse((period) => this.storeSweptPeriod(period));
  private readonly pulse2 = new Pulse();
  private readonly wave = new Wave(this.registers.subarray(WAVE_RAM));
  private readonly noise = new Noise();
  private readonly channels: readonly Channel[] = [this.pulse1, this.pulse2, this.wave, this.noise];
  private readonly left: Side;
  private readonly right: Side;
  private readonly cyclesPerSample: number;
  private readonly levels: [number, number, number, number] = [0, 0, 0, 0];
  private muted = 0;
  private frameStep = 0;
  private frameCountdown = FRAME_CYCLES;
  /** Cycles already run past the start of the next output sample. */
  private overrun = 0;

  constructor(sampleRate: number) {
    this.cyclesPerSample = GAME_BOY_CLOCK_HZ / sampleRate;
    this.left = new Side(sampleRate);
    this.right = new Side(sampleRate);
  }

  setMuted(mask: number) {
    this.muted = mask;
  }

  /** `address` is $FF10 to $FF3F. */
  write(address: number, value: number) {
    const register = address - 0xff10;

    if (register >= WAVE_RAM) {
      // The DMG ignores writes to its wave memory while the voice plays from it.
      if (!this.wave.enabled) {
        this.registers[register] = value;
      }
    } else if (register === POWER) {
      this.setPower((value & 0x80) !== 0);
    } else if ((this.registers[POWER]! & 0x80) !== 0) {
      this.writeRegister(register, value);
    }

    this.storeStatus();
  }

  render(left: Float32Array, right: Float32Array, scopes: readonly Float32Array[], from: number, to: number) {
    const connected = this.channels.some((channel) => channel.dacOn);

    for (let index = from; index < to; index += 1) {
      this.runSample();
      left[index] = this.left.read(connected);
      right[index] = this.right.read(connected);

      for (let voice = 0; voice < VOICE_COUNT; voice += 1) {
        scopes[voice]![index] = this.levels[voice]! / 15;
      }
    }

    this.storeStatus();
  }

  private writeRegister(register: number, value: number) {
    this.registers[register] = value;
    this.channels[Math.floor(register / REGISTERS_PER_VOICE)]?.write(register % REGISTERS_PER_VOICE, value);
  }

  /** Switching the sound unit off clears everything but the wave memory. */
  private setPower(on: boolean) {
    if (!on) {
      for (let register = 0; register < POWER; register += 1) {
        this.writeRegister(register, 0);
      }
    }

    this.registers[POWER] = on ? 0x80 : 0;
  }

  /** The low bits of the power register say which voices are on. */
  private storeStatus() {
    const playing = this.channels.reduce((bits, channel, voice) => bits | (channel.enabled ? 1 << voice : 0), 0);
    this.registers[POWER] = (this.registers[POWER]! & 0x80) | playing;
  }

  private storeSweptPeriod(period: number) {
    this.registers[0x03] = period & 0xff;
    this.registers[0x04] = (this.registers[0x04]! & 0xf8) | (period >> 8);
  }

  private runSample() {
    let time = this.overrun;

    while (time < this.cyclesPerSample) {
      const step = Math.min(
        this.pulse1.countdown,
        this.pulse2.countdown,
        this.wave.countdown,
        this.noise.countdown,
        this.frameCountdown,
        Math.ceil(this.cyclesPerSample - time),
      );

      time += step;

      if ((this.pulse1.countdown -= step) === 0) this.pulse1.clockWave();
      if ((this.pulse2.countdown -= step) === 0) this.pulse2.clockWave();
      if ((this.wave.countdown -= step) === 0) this.wave.clockWave();
      if ((this.noise.countdown -= step) === 0) this.noise.clockWave();
      if ((this.frameCountdown -= step) === 0) this.clockFrame();

      this.mix(time / this.cyclesPerSample);
    }

    this.overrun = time - this.cyclesPerSample;
  }

  private clockFrame() {
    const { length, sweep, envelope } = frameSequence[this.frameStep]!;
    this.frameStep = (this.frameStep + 1) & 7;
    this.frameCountdown = FRAME_CYCLES;

    if (length) {
      this.channels.forEach((channel) => channel.clockLength());
    }

    if (sweep) {
      this.pulse1.clockSweep();
    }

    if (envelope) {
      this.pulse1.envelope.clock();
      this.pulse2.envelope.clock();
      this.noise.envelope.clock();
    }
  }

  private mix(offset: number) {
    const panning = this.registers[PANNING]!;
    const volume = this.registers[VOLUME]!;
    let left = 0;
    let right = 0;

    for (let voice = 0; voice < VOICE_COUNT; voice += 1) {
      const channel = this.channels[voice]!;
      const level = channel.output;
      this.levels[voice] = level;

      if (!channel.dacOn) {
        continue;
      }

      // A running DAC turns 0 into its highest voltage, not into silence. A muted voice rests there too.
      const analog = 1 - (((this.muted >> voice) & 1) === 1 ? 0 : level) / 7.5;

      if (((panning >> (voice + 4)) & 1) === 1) left += analog;
      if (((panning >> voice) & 1) === 1) right += analog;
    }

    this.left.setLevel(offset, left * OUTPUT_GAIN * ((((volume >> 4) & 7) + 1) / 8));
    this.right.setLevel(offset, right * OUTPUT_GAIN * (((volume & 7) + 1) / 8));
  }
}
