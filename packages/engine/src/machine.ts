/**
 * A machine is one piece of sound hardware. `MachineSpec` is plain data: the editor draws itself from it and songs are
 * validated against it. `MachineCore` is the emulated chip plus the small sound driver a game would have shipped.
 * Nothing outside `machines/` may name a specific machine.
 */

export type ControlOption = { value: number; label: string };

type ControlBase = {
  id: string;
  label: string;
  /** One sentence on what the hardware does with this value. */
  help: string;
  initial: number;
};

export type ControlSpec =
  | (ControlBase & { kind: "level"; min: number; max: number; zeroLabel?: string })
  | (ControlBase & { kind: "choice"; options: readonly ControlOption[] })
  | (ControlBase & { kind: "duty"; options: readonly (ControlOption & { pattern: readonly (0 | 1)[] })[] })
  | (ControlBase & { kind: "slot"; bank: BankId });

export type KeyMap =
  /** A melodic voice. Pitches are MIDI note numbers inside what the chip's timer can reach. */
  | { kind: "notes"; low: number; high: number }
  /** A voice with a fixed list of rates. Pitches are row indexes, slowest first. */
  | { kind: "rows"; rows: readonly { label: string; detail: string }[]; midiBase: number };

export type VoiceSpec = {
  id: string;
  name: string;
  /** Up to four letters, for tight spaces. */
  short: string;
  about: string;
  keys: KeyMap;
  controls: readonly ControlSpec[];
  /** The control MIDI velocity drives. A voice the hardware gives no volume has none. */
  velocityControl?: string;
  /** The hardware plays the sound to its end, so releasing the note does nothing. */
  oneShot?: boolean;
};

export type BankId = "samples" | "waves";

export type BankSpecs = {
  /** 1-bit delta samples. */
  samples?: { slots: number; maxBytes: number; rates: readonly number[] };
  /** Drawn single-cycle waves. */
  waves?: { slots: number; length: number; max: number; presets: readonly WaveSlot[] };
};

export type MachineSpec = {
  id: string;
  name: string;
  chip: string;
  year: number;
  tagline: string;
  /** Limits worth telling a musician about, one sentence each. */
  facts: readonly string[];
  clockHz: number;
  /** The video frame rate. Sound drivers ran once per frame, so notes and effects move on this clock. */
  tickHz: number;
  stereo: boolean;
  voices: readonly VoiceSpec[];
  banks: BankSpecs;
  registers: { base: number; count: number };
  /** The speaker the machine was usually heard through. */
  speaker: { label: string; highpassHz: number; lowpassHz: number };
};

export type Params = Readonly<Record<string, number>>;

export type SampleSlot = {
  name: string;
  /** Index into the machine's sample rates at which the sound plays at its recorded speed. */
  rate: number;
  /** Delta bits, least significant first, as the hardware reads them. */
  bytes: Uint8Array;
};

export type WaveSlot = { name: string; points: readonly number[] };

export type Banks = {
  samples: readonly SampleSlot[];
  waves: readonly WaveSlot[];
};

export type Tuning = {
  /** The value written to the pitch register. */
  register: number;
  hz: number;
  /** How far the nearest pitch the chip can make is from equal temperament. */
  cents: number;
};

export interface MachineCore {
  /** A live view of the chip's registers, updated in place. */
  readonly registers: Uint8Array;
  loadBanks(banks: Banks): void;
  noteOn(voice: number, pitch: number, params: Params): void;
  noteOff(voice: number): void;
  /** Stops a voice at once, even one that otherwise plays its sound to the end. */
  cut(voice: number): void;
  /** Pitch wheel, in semitones. */
  bend(voice: number, semitones: number): void;
  /** Bit n silences voice n in the output. The chip itself keeps running. */
  setMuted(mask: number): void;
  /** Runs the sound driver for one video frame. */
  tick(): void;
  /**
   * Runs the chip and writes samples [from, to). `scopes[voice]` receives that voice's own output, -1 to 1.
   */
  render(left: Float32Array, right: Float32Array, scopes: readonly Float32Array[], from: number, to: number): void;
}

/** Turns recordings into what the machine's memory holds, and back for drawing. */
export type SampleCodec = {
  /** Audio from -1 to 1. Picks the best rate that still fits. */
  encode(name: string, pcm: ArrayLike<number>, inputRate: number): SampleSlot;
  decode(bytes: Uint8Array): Float32Array;
};

export type Machine<Id extends string = string> = {
  spec: MachineSpec & { id: Id };
  /** Needed by a machine with a sample bank. */
  samples?: SampleCodec;
  createCore(sampleRate: number): MachineCore;
  /** Null for voices that play rows instead of notes. */
  tuning(voiceId: string, pitch: number): Tuning | null;
};

export function getInitialParams(voice: VoiceSpec): Record<string, number> {
  return Object.fromEntries(voice.controls.map((control) => [control.id, control.initial]));
}

export function isControlValue(control: ControlSpec, value: number, banks: BankSpecs): boolean {
  if (!Number.isInteger(value)) {
    return false;
  }

  switch (control.kind) {
    case "level":
      return value >= control.min && value <= control.max;
    case "choice":
    case "duty":
      return control.options.some((option) => option.value === value);
    case "slot":
      return value >= 0 && value < (banks[control.bank]?.slots ?? 0);
  }
}

export function getPitchRange(voice: VoiceSpec): { low: number; high: number } {
  return voice.keys.kind === "notes"
    ? { low: voice.keys.low, high: voice.keys.high }
    : { low: 0, high: voice.keys.rows.length - 1 };
}

/** The pitch a MIDI key plays on this voice, or null when the hardware cannot reach it. */
export function getPitchForMidiNote(voice: VoiceSpec, midiNote: number): number | null {
  if (voice.keys.kind === "notes") {
    return midiNote >= voice.keys.low && midiNote <= voice.keys.high ? midiNote : null;
  }

  const count = voice.keys.rows.length;
  return (((midiNote - voice.keys.midiBase) % count) + count) % count;
}
