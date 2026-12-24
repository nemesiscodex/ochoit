import { arpeggioControl, getDrivenPitch, slideControl, vibratoControl } from "../../driver";
import {
  getInitialParams,
  type Banks,
  type ControlSpec,
  type Machine,
  type MachineCore,
  type Params,
  type VoiceSpec,
  type WaveSlot,
} from "../../machine";
import { centsBetween, formatRate, midiToHz } from "../../pitch";
import { ApuDmg, dutyPatterns, GAME_BOY_CLOCK_HZ } from "./apu";

const volumeControl = {
  kind: "level",
  id: "volume",
  label: "Volume",
  help: "The loudness the note starts at. The voice has 16 steps.",
  initial: 12,
  min: 1,
  max: 15,
} as const satisfies ControlSpec;

const envelopeControl = {
  kind: "level",
  id: "envelope",
  label: "Envelope",
  help: "The chip changes the volume by itself. Negative fades out, positive swells, and smaller numbers are faster.",
  initial: 0,
  min: -7,
  max: 7,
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
  help: "The chip bends the pitch by itself. Negative falls, positive rises until the voice cuts out, and smaller numbers bend further each time.",
  initial: 0,
  min: -7,
  max: 7,
  zeroLabel: "Off",
} as const satisfies ControlSpec;

const sweepRateControl = {
  kind: "level",
  id: "sweepRate",
  label: "Sweep wait",
  help: "How long the chip waits between bends. At 0 it never bends.",
  initial: 3,
  min: 0,
  max: 7,
  zeroLabel: "Never",
} as const satisfies ControlSpec;

const panControl = {
  kind: "choice",
  id: "pan",
  label: "Side",
  help: "Which side plays the voice. The chip can only switch each side on or off.",
  initial: 1,
  options: [
    { value: 0, label: "Left" },
    { value: 1, label: "Both" },
    { value: 2, label: "Right" },
  ],
} as const satisfies ControlSpec;

const pulseControls = [
  dutyControl,
  volumeControl,
  envelopeControl,
  arpeggioControl,
  vibratoControl,
  slideControl,
] as const;

const noiseRates = [7, 6, 5, 4, 3, 2, 1, 0].flatMap((shift) =>
  [7, 6, 5, 4].map((divisor) => ({ shift, divisor, hz: 262_144 / (divisor * 2 ** shift) })),
);

const voices = [
  {
    id: "pulse1",
    name: "Pulse 1",
    short: "PU1",
    about: "A square wave with four widths, and the only voice the chip can bend by itself.",
    keys: { kind: "notes", low: 36, high: 107 },
    controls: [...pulseControls, sweepControl, sweepRateControl, panControl],
    velocityControl: "volume",
  },
  {
    id: "pulse2",
    name: "Pulse 2",
    short: "PU2",
    about: "The same square wave without the sweep. Usually harmony or echo.",
    keys: { kind: "notes", low: 36, high: 107 },
    controls: [...pulseControls, panControl],
    velocityControl: "volume",
  },
  {
    id: "wave",
    name: "Wave",
    short: "WAV",
    about: "Plays a wave you draw, usually the bass. The chip gives it only three loudness steps.",
    keys: { kind: "notes", low: 24, high: 95 },
    controls: [
      { kind: "slot", id: "wave", label: "Wave", help: "Which drawn wave to play.", initial: 0, bank: "waves" },
      {
        kind: "choice",
        id: "level",
        label: "Level",
        help: "The chip halves the wave's numbers to make it quieter, which also makes it rougher.",
        initial: 1,
        options: [
          { value: 3, label: "25%" },
          { value: 2, label: "50%" },
          { value: 1, label: "100%" },
        ],
      },
      arpeggioControl,
      vibratoControl,
      slideControl,
      panControl,
    ],
  },
  {
    id: "noise",
    name: "Noise",
    short: "NOI",
    about: "Random hiss at 32 speeds. Drums, wind and explosions.",
    keys: {
      kind: "rows",
      rows: noiseRates.map(({ hz }, row) => ({ label: `N${row}`, detail: formatRate(hz) })),
      midiBase: 36,
    },
    controls: [
      volumeControl,
      { ...envelopeControl, initial: -1 },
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
      panControl,
    ],
    velocityControl: "volume",
  },
] as const satisfies readonly VoiceSpec[];

const wavePresets: readonly WaveSlot[] = [
  {
    name: "Full bass",
    points: [
      9, 12, 14, 15, 15, 14, 13, 12, 11, 11, 10, 10, 9, 9, 8, 8, 7, 7, 6, 6, 5, 5, 4, 4, 3, 2, 1, 0, 0, 1, 3, 6,
    ],
  },
  {
    name: "Soft triangle",
    points: [
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0,
    ],
  },
  {
    name: "Bright saw",
    points: [
      0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15,
    ],
  },
  {
    name: "Organ",
    points: [
      11, 15, 14, 14, 15, 14, 11, 11, 14, 15, 11, 8, 8, 6, 4, 5, 10, 11, 9, 7, 7, 4, 0, 1, 4, 4, 1, 0, 1, 1, 0, 4,
    ],
  },
];

const WAVE = 2;
const NOISE = 3;
const WAVE_POINTS = 32;
const WAVE_RAM = 0xff30;
const VOLUME = 0xff24;
const PANNING = 0xff25;
const POWER = 0xff26;
const TRIGGER = 0x80;

// Volume 0 with the envelope pointing up is silent but keeps the DAC on. Turning the DAC off instead makes a pop.
const SILENT = 0x08;

// The bits each side choice sets in the panning register, for voice 0.
const panBits = [0x10, 0x11, 0x01] as const;

/** What a pitched voice plays at period 2047, in Hz. The noise has no pitch register, so it has no entry. */
const fastestHz: readonly number[] = [131_072, 131_072, 65_536];

// Past this a rising slide is out of hearing, and following it further only costs time.
const HIGHEST_PERIOD = 2041;

function getPeriod(voiceHz: number, pitch: number) {
  return Math.min(HIGHEST_PERIOD, Math.max(0, 2048 - Math.round(voiceHz / midiToHz(pitch))));
}

/** The address of one of a voice's five registers. */
function getAddress(voice: number, register: 0 | 1 | 2 | 3 | 4) {
  return 0xff10 + voice * 5 + register;
}

type VoiceState = { on: boolean; pitch: number; params: Params; ticks: number; bend: number; period: number };

class GameBoyCore implements MachineCore {
  private readonly apu: ApuDmg;
  private readonly states: VoiceState[] = voices.map((voice) => ({
    on: false,
    pitch: 60,
    params: getInitialParams(voice),
    ticks: 0,
    bend: 0,
    period: 0,
  }));
  private waves = wavePresets;

  constructor(sampleRate: number) {
    this.apu = new ApuDmg(sampleRate);
    this.apu.write(POWER, 0x80);
    this.apu.write(VOLUME, 0x77);
    this.apu.write(PANNING, 0xff);
    this.apu.write(getAddress(0, 2), SILENT);
    this.apu.write(getAddress(1, 2), SILENT);
    this.apu.write(getAddress(WAVE, 0), 0x80);
    this.apu.write(getAddress(NOISE, 2), SILENT);
    this.settle(sampleRate);
  }

  get registers() {
    return this.apu.registers;
  }

  setMuted(mask: number) {
    this.apu.setMuted(mask);
  }

  loadBanks(banks: Banks) {
    this.waves = banks.waves;
  }

  noteOn(voice: number, pitch: number, params: Params) {
    const state = this.states[voice]!;
    Object.assign(state, { on: true, pitch, params, ticks: 0 });
    this.writePan(voice, params);

    if (voice === NOISE) {
      const { shift, divisor } = noiseRates[pitch]!;
      this.apu.write(getAddress(voice, 2), getEnvelopeRegister(params));
      this.apu.write(getAddress(voice, 3), (shift << 4) | ((params.mode ?? 0) << 3) | divisor);
      this.apu.write(getAddress(voice, 4), TRIGGER);
      return;
    }

    if (voice === WAVE) {
      this.loadWave(params.wave ?? 0);
      this.apu.write(getAddress(voice, 2), (params.level ?? 1) << 5);
    } else {
      if (voice === 0) {
        this.apu.write(getAddress(voice, 0), getSweepRegister(params));
      }

      this.apu.write(getAddress(voice, 1), (params.duty ?? 0) << 6);
      this.apu.write(getAddress(voice, 2), getEnvelopeRegister(params));
    }

    state.period = getDrivenPeriod(voice, state);
    this.writePeriod(voice, state.period, TRIGGER);
  }

  cut(voice: number) {
    this.noteOff(voice);
  }

  noteOff(voice: number) {
    const state = this.states[voice]!;

    if (!state.on) {
      return;
    }

    state.on = false;

    if (voice === WAVE) {
      this.apu.write(getAddress(voice, 2), 0);
      return;
    }

    // The chip only takes a new volume when the voice is triggered again.
    this.apu.write(getAddress(voice, 2), SILENT);
    this.apu.write(getAddress(voice, 4), TRIGGER | (this.apu.registers[voice * 5 + 4]! & 7));
  }

  bend(voice: number, semitones: number) {
    this.states[voice]!.bend = semitones;
  }

  tick() {
    this.states.forEach((state, voice) => {
      if (!state.on || voice === NOISE) {
        return;
      }

      state.ticks += 1;
      const period = getDrivenPeriod(voice, state);

      // Writing an unchanged pitch would undo the chip's own sweep.
      if (period !== state.period) {
        state.period = period;
        this.writePeriod(voice, period, 0);
      }
    });
  }

  render(left: Float32Array, right: Float32Array, scopes: readonly Float32Array[], from: number, to: number) {
    this.apu.render(left, right, scopes, from, to);
  }

  /** Lets the pop of switching the console on die away before anyone listens. */
  private settle(sampleRate: number) {
    const samples = Math.ceil(sampleRate / 10);
    const unheard = new Float32Array(samples);
    this.apu.render(
      unheard,
      unheard,
      voices.map(() => unheard),
      0,
      samples,
    );
  }

  private writePan(voice: number, params: Params) {
    const others = this.apu.registers[PANNING - 0xff10]! & ~(0x11 << voice);
    this.apu.write(PANNING, others | (panBits[params.pan ?? 1]! << voice));
  }

  private writePeriod(voice: number, period: number, trigger: number) {
    this.apu.write(getAddress(voice, 3), period & 0xff);
    this.apu.write(getAddress(voice, 4), trigger | (period >> 8));
  }

  /** The chip ignores wave writes while the voice plays, so drivers switched it off first. */
  private loadWave(slot: number) {
    const points = this.waves[slot]?.points ?? [];
    this.apu.write(getAddress(WAVE, 0), 0);

    for (let index = 0; index < WAVE_POINTS; index += 2) {
      this.apu.write(WAVE_RAM + index / 2, ((points[index] ?? 0) << 4) | (points[index + 1] ?? 0));
    }

    this.apu.write(getAddress(WAVE, 0), 0x80);
  }
}

function getDrivenPeriod(voice: number, { pitch, params, ticks, bend }: VoiceState) {
  return getPeriod(fastestHz[voice]!, getDrivenPitch(pitch, params, ticks, bend));
}

function getEnvelopeRegister(params: Params) {
  const envelope = params.envelope ?? 0;
  return ((params.volume ?? 15) << 4) | (envelope > 0 ? 0x08 : 0) | Math.abs(envelope);
}

function getSweepRegister(params: Params) {
  const sweep = params.sweep ?? 0;

  // A wait with no bend size doubles the period and turns the voice off, so no sweep means no wait either.
  return sweep === 0 ? 0 : ((params.sweepRate ?? 0) << 4) | (sweep < 0 ? 0x08 : 0) | Math.abs(sweep);
}

export const gameBoy: Machine<"gameboy"> = {
  spec: {
    id: "gameboy",
    name: "Game Boy",
    chip: "DMG-CPU",
    year: 1989,
    tagline: "Two pulses, a wave you draw and noise, in stereo.",
    facts: [
      "Four voices, and each one plays a single note at a time.",
      "The wave voice has 32 points of 16 heights and only three loudness steps.",
      "Each voice can play left, right or both, with nothing in between.",
    ],
    clockHz: GAME_BOY_CLOCK_HZ,
    tickHz: 59.7275,
    stereo: true,
    voices,
    banks: { waves: { slots: wavePresets.length, length: WAVE_POINTS, max: 15, presets: wavePresets } },
    registers: { base: 0xff10, count: 0x30 },
    speaker: { label: "Game Boy speaker", highpassHz: 300, lowpassHz: 6500 },
  },
  createCore: (sampleRate) => new GameBoyCore(sampleRate),
  tuning(voiceId, pitch) {
    const voiceHz = fastestHz[voices.findIndex((candidate) => candidate.id === voiceId)];

    if (voiceHz === undefined) {
      return null;
    }

    const register = getPeriod(voiceHz, pitch);
    const hz = voiceHz / (2048 - register);
    return { register, hz, cents: centsBetween(hz, midiToHz(pitch)) };
  },
};
