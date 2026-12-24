import { arpeggioControl, getDrivenPitch, slideControl, vibratoControl } from "../../driver";
import {
  getInitialParams,
  type Banks,
  type ControlSpec,
  type Machine,
  type MachineCore,
  type Params,
  type VoiceSpec,
} from "../../machine";
import { centsBetween, formatRate, midiToHz } from "../../pitch";
import { Apu2A03, DMC_MEMORY_BYTES, dutyPatterns, NES_CLOCK_HZ, noisePeriods } from "./apu";
import { decodeDpcm, DPCM_MAX_BYTES, DPCM_START_LEVEL, dpcmRates, encodeDpcm } from "./dpcm";

const volumeControl = {
  kind: "level",
  id: "volume",
  label: "Volume",
  help: "The voice has 16 loudness steps.",
  initial: 12,
  min: 1,
  max: 15,
} as const satisfies ControlSpec;

const fadeControl = {
  kind: "level",
  id: "fade",
  label: "Fade",
  help: "Frames between each one-step drop in volume. Low numbers pluck, high numbers fade slowly.",
  initial: 0,
  min: 0,
  max: 15,
  zeroLabel: "Hold",
} as const satisfies ControlSpec;

const dutyControl = {
  kind: "duty",
  id: "duty",
  label: "Duty",
  help: "How long the wave stays high. Thin waves buzz, the even one sounds hollow.",
  initial: 2,
  options: [
    { value: 0, label: "12.5%", pattern: dutyPatterns[0] },
    { value: 1, label: "25%", pattern: dutyPatterns[1] },
    { value: 2, label: "50%", pattern: dutyPatterns[2] },
    { value: 3, label: "75%", pattern: dutyPatterns[3] },
  ],
} as const satisfies ControlSpec;

const sweepControl = {
  kind: "level",
  id: "sweep",
  label: "Sweep",
  help: "The chip bends the pitch by itself. Negative falls, positive rises, and smaller numbers bend further each time.",
  initial: 0,
  min: -7,
  max: 7,
  zeroLabel: "Off",
} as const satisfies ControlSpec;

const sweepRateControl = {
  kind: "level",
  id: "sweepRate",
  label: "Sweep wait",
  help: "How long the chip waits between bends.",
  initial: 1,
  min: 0,
  max: 7,
} as const satisfies ControlSpec;

const pulseControls = [
  dutyControl,
  volumeControl,
  fadeControl,
  arpeggioControl,
  vibratoControl,
  slideControl,
  sweepControl,
  sweepRateControl,
] as const;

const noiseRows = [...noisePeriods]
  .reverse()
  .map((period, row) => ({ label: `N${row.toString(16).toUpperCase()}`, detail: formatRate(NES_CLOCK_HZ / period) }));

const voices = [
  {
    id: "pulse1",
    name: "Pulse 1",
    short: "PU1",
    about: "A square wave with four widths. Usually the melody.",
    keys: { kind: "notes", low: 33, high: 107 },
    controls: pulseControls,
    velocityControl: "volume",
  },
  {
    id: "pulse2",
    name: "Pulse 2",
    short: "PU2",
    about: "The same square wave again. Usually harmony or echo.",
    keys: { kind: "notes", low: 33, high: 107 },
    controls: pulseControls,
    velocityControl: "volume",
  },
  {
    id: "triangle",
    name: "Triangle",
    short: "TRI",
    about: "A stepped triangle wave for bass. The chip gives it no volume, only on and off.",
    keys: { kind: "notes", low: 21, high: 107 },
    controls: [arpeggioControl, vibratoControl, slideControl],
  },
  {
    id: "noise",
    name: "Noise",
    short: "NOI",
    about: "Random hiss at 16 speeds. Drums, wind and explosions.",
    keys: { kind: "rows", rows: noiseRows, midiBase: 36 },
    controls: [
      { ...volumeControl },
      { ...fadeControl, initial: 2 },
      {
        kind: "choice",
        id: "mode",
        label: "Loop",
        help: "The long loop hisses. The short one repeats fast enough to ring like metal.",
        initial: 0,
        options: [
          { value: 0, label: "Long" },
          { value: 1, label: "Short" },
        ],
      },
    ],
    velocityControl: "volume",
  },
  {
    id: "sample",
    name: "Sample",
    short: "DMC",
    about: "Plays a short recording made of 1-bit steps, at 16 speeds and one volume.",
    keys: {
      kind: "rows",
      rows: dpcmRates.map((rate, row) => ({ label: `R${row.toString(16).toUpperCase()}`, detail: formatRate(rate) })),
      midiBase: 36,
    },
    controls: [
      { kind: "slot", id: "sample", label: "Clip", help: "Which recording to play.", initial: 0, bank: "samples" },
    ],
    oneShot: true,
  },
] as const satisfies readonly VoiceSpec[];

const SAMPLE_SLOTS = 4;
const slotBytes = DMC_MEMORY_BYTES / SAMPLE_SLOTS;

function getTimer(voice: number, pitch: number) {
  // The triangle takes 32 steps per cycle on the full clock, the pulses 8 steps on half of it.
  const divider = voice === 2 ? 32 : 16;
  const timer = Math.round(NES_CLOCK_HZ / (divider * midiToHz(pitch))) - 1;
  return Math.min(0x7ff, Math.max(voice === 2 ? 2 : 8, timer));
}

type VoiceState = { on: boolean; pitch: number; params: Params; ticks: number; bend: number; timer: number };

class NesCore implements MachineCore {
  private readonly apu: Apu2A03;
  private readonly states: VoiceState[] = voices.map((voice) => ({
    on: false,
    pitch: 60,
    params: getInitialParams(voice),
    ticks: 0,
    bend: 0,
    timer: -1,
  }));
  private samples: Banks["samples"] = [];

  constructor(sampleRate: number) {
    this.apu = new Apu2A03(sampleRate);
    this.apu.write(0x4011, DPCM_START_LEVEL);
    this.apu.write(0x4015, 0x0f);
    this.settle(sampleRate);
  }

  /** The idle chip already puts out a steady level. Let the output stage absorb it, or the first sample is a pop. */
  private settle(sampleRate: number) {
    const length = Math.ceil(sampleRate / 10);
    const discarded = new Float32Array(length);
    this.apu.render(discarded, Array.from({ length: voices.length }, () => discarded), 0, length);
  }

  get registers() {
    return this.apu.registers;
  }

  setMuted(mask: number) {
    this.apu.setMuted(mask);
  }

  loadBanks(banks: Banks) {
    this.samples = banks.samples;
    this.apu.sampleMemory.fill(0x55);
    banks.samples.slice(0, SAMPLE_SLOTS).forEach((sample, slot) => {
      this.apu.sampleMemory.set(sample.bytes.subarray(0, DPCM_MAX_BYTES), slot * slotBytes);
    });
  }

  noteOn(voice: number, pitch: number, params: Params) {
    const state = this.states[voice]!;
    Object.assign(state, { on: true, pitch, params, ticks: 0, timer: -1 });

    if (voice === 4) {
      this.startSample(pitch, params);
      return;
    }

    if (voice === 3) {
      this.writeVolume(voice, state);
      this.apu.write(0x400e, ((params.mode ?? 0) << 7) | (15 - pitch));
      this.apu.write(0x400f, 0x08);
      return;
    }

    if (voice === 2) {
      this.apu.write(0x4008, 0xff);
    } else {
      this.writeVolume(voice, state);
      this.apu.write(0x4001 + voice * 4, getSweepRegister(params));
    }

    this.writePitch(voice, state);
  }

  noteOff(voice: number) {
    const state = this.states[voice]!;

    if (!state.on || voice === 4) {
      return;
    }

    state.on = false;

    if (voice === 2) {
      this.apu.write(0x4008, 0x80);
      this.apu.write(0x400b, this.apu.registers[0x0b]!);
      return;
    }

    this.apu.write(0x4000 + voice * 4, 0x30 | ((voice < 2 ? (state.params.duty ?? 0) : 0) << 6));
  }

  cut(voice: number) {
    if (voice === 4) {
      this.apu.write(0x4015, 0x0f);
    } else {
      this.noteOff(voice);
    }
  }

  bend(voice: number, semitones: number) {
    this.states[voice]!.bend = semitones;
  }

  tick() {
    this.states.forEach((state, voice) => {
      if (!state.on || voice === 4) {
        return;
      }

      state.ticks += 1;

      if (voice !== 2 && (state.params.fade ?? 0) > 0) {
        this.writeVolume(voice, state);
      }

      if (voice < 3) {
        this.writePitch(voice, state);
      }
    });
  }

  render(left: Float32Array, right: Float32Array, scopes: readonly Float32Array[], from: number, to: number) {
    this.apu.render(left, scopes, from, to);

    if (left !== right) {
      right.set(left.subarray(from, to), from);
    }
  }

  private writeVolume(voice: number, { params, ticks }: VoiceState) {
    const fade = params.fade ?? 0;
    const volume = Math.max(0, (params.volume ?? 15) - (fade === 0 ? 0 : Math.floor(ticks / fade)));
    this.apu.write(0x4000 + voice * 4, ((params.duty ?? 0) << 6) | 0x30 | volume);
  }

  private writePitch(voice: number, state: VoiceState) {
    const timer = getTimer(voice, getDrivenPitch(state.pitch, state.params, state.ticks, state.bend));

    if (timer === state.timer) {
      return;
    }

    this.apu.write(0x4002 + voice * 4, timer & 0xff);

    // Writing the high byte restarts a pulse wave and clicks, so drivers only did it when it changed.
    if (timer >> 8 !== state.timer >> 8) {
      this.apu.write(0x4003 + voice * 4, 0x08 | (timer >> 8));
    }

    state.timer = timer;
  }

  private startSample(rate: number, params: Params) {
    const slot = params.sample ?? 0;
    const sample = this.samples[slot];

    if (sample === undefined || sample.bytes.length === 0) {
      return;
    }

    this.apu.write(0x4015, 0x0f);
    this.apu.write(0x4010, rate);
    this.apu.write(0x4011, DPCM_START_LEVEL);
    this.apu.write(0x4012, (slot * slotBytes) / 64);
    this.apu.write(0x4013, Math.ceil((Math.min(sample.bytes.length, DPCM_MAX_BYTES) - 1) / 16));
    this.apu.write(0x4015, 0x1f);
  }
}

function getSweepRegister(params: Params) {
  const sweep = params.sweep ?? 0;

  // With the sweep off, the negate bit still has to be set or the chip mutes low notes.
  return sweep === 0 ? 0x08 : 0x80 | ((params.sweepRate ?? 0) << 4) | (sweep > 0 ? 0x08 : 0) | Math.abs(sweep);
}

export const nes: Machine<"nes"> = {
  spec: {
    id: "nes",
    name: "NES",
    chip: "2A03",
    year: 1985,
    tagline: "Two pulses, a triangle, noise and crunchy samples.",
    facts: [
      "Five voices, and each one plays a single note at a time.",
      "The triangle has no volume control.",
      "A loud sample makes the triangle and noise quieter.",
    ],
    clockHz: NES_CLOCK_HZ,
    tickHz: 60.0988,
    stereo: false,
    voices,
    banks: { samples: { slots: SAMPLE_SLOTS, maxBytes: DPCM_MAX_BYTES, rates: dpcmRates } },
    registers: { base: 0x4000, count: 0x18 },
    speaker: { label: "TV speaker", highpassHz: 180, lowpassHz: 5200 },
  },
  samples: { encode: (name, pcm, inputRate) => encodeDpcm(name, pcm, inputRate), decode: decodeDpcm },
  createCore: (sampleRate) => new NesCore(sampleRate),
  tuning(voiceId, pitch) {
    const voice = voices.findIndex((candidate) => candidate.id === voiceId);

    if (voice < 0 || voice > 2) {
      return null;
    }

    const register = getTimer(voice, pitch);
    const hz = NES_CLOCK_HZ / ((voice === 2 ? 32 : 16) * (register + 1));
    return { register, hz, cents: centsBetween(hz, midiToHz(pitch)) };
  },
};
