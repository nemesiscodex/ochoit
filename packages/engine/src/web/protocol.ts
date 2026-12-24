import type { Params } from "../machine";
import type { PlayOptions } from "../player";
import type { Song } from "../song";

export const PROCESSOR_NAME = "ochoit-studio";
export const SCOPE_LENGTH = 1024;

export type StudioCommand =
  | { type: "song"; song: Song }
  | ({ type: "play" } & PlayOptions)
  | { type: "stop" }
  | { type: "noteOn"; voice: number; pitch: number; params: Params }
  | { type: "noteOff"; voice: number; pitch: number }
  | { type: "releaseAll" }
  | { type: "skipPerformed"; voice: number; at: number }
  | { type: "bend"; voice: number; semitones: number }
  | { type: "metronome"; on: boolean };

/** What the audio thread says about itself, about 60 times a second. */
export type StudioReport = {
  /** Audio clock time, in seconds, at which `elapsed` is true. */
  time: number;
  elapsed: number;
  playing: boolean;
  registers: Uint8Array;
  /** The newest output of each voice, 0 to 1. */
  scopes: Float32Array[];
};
