import type { Params } from "./machine";
import { UNITS_PER_STEP, type Note } from "./song";

/** Grid sizes in units. `free` keeps your timing, and the machine then plays it on its nearest video frame. */
export const snapOptions = [
  { id: "step", label: "Step", units: UNITS_PER_STEP },
  { id: "half", label: "½", units: UNITS_PER_STEP / 2 },
  { id: "triplet", label: "⅓", units: UNITS_PER_STEP / 3 },
  { id: "free", label: "Free", units: 1 },
] as const;

export type SnapId = (typeof snapOptions)[number]["id"];

export function getSnapUnits(snap: SnapId) {
  return snapOptions.find((option) => option.id === snap)!.units;
}

type HeldKey = { pitch: number; params: Params };
type OpenVoice = {
  /** Keys down on this voice, oldest first. The newest one sounds, exactly as the player does it. */
  held: HeldKey[];
  from: number;
};

export type TakeOptions = {
  songUnits: number;
  snapUnits: number;
  /** Whether letting go returns to a key still held. True for melodies, false for drums. */
  returnsToHeld: boolean;
};

export type TakenNote = {
  voiceId: string;
  note: Note;
  /** The note was let go before the step it snapped to, so the loop has yet to reach it. */
  isAhead: boolean;
};

/**
 * Turns keys pressed over a running loop into notes. Positions are song units that keep growing across loops, so a
 * key held over the loop point still has a length.
 */
export class TakeRecorder {
  private readonly voices = new Map<string, OpenVoice>();

  /** Ends the note already sounding on that voice, since the hardware plays one at a time. */
  press(voiceId: string, pitch: number, params: Params, at: number, options: TakeOptions): TakenNote | null {
    const open = this.voices.get(voiceId);
    const replaced = open === undefined ? null : createNote(voiceId, open, at, options);
    const held = (open?.held ?? []).filter((key) => key.pitch !== pitch);
    this.voices.set(voiceId, { held: [...held, { pitch, params }], from: at });
    return replaced;
  }

  release(voiceId: string, pitch: number, at: number, options: TakeOptions): TakenNote | null {
    const open = this.voices.get(voiceId);

    if (open === undefined) {
      return null;
    }

    const held = open.held.filter((key) => key.pitch !== pitch);

    if (open.held.at(-1)?.pitch !== pitch) {
      this.voices.set(voiceId, { ...open, held });
      return null;
    }

    if (held.length > 0 && options.returnsToHeld) {
      this.voices.set(voiceId, { held, from: at });
    } else {
      this.voices.delete(voiceId);
    }

    return createNote(voiceId, open, at, options);
  }

  releaseAll(at: number, getOptions: (voiceId: string) => TakeOptions): (TakenNote | null)[] {
    const notes = [...this.voices].map(([voiceId, open]) => createNote(voiceId, open, at, getOptions(voiceId)));
    this.voices.clear();
    return notes;
  }
}

function createNote(
  voiceId: string,
  { held, from }: OpenVoice,
  to: number,
  { songUnits, snapUnits }: TakeOptions,
): TakenNote | null {
  const { pitch, params } = held.at(-1)!;
  const start = Math.round(from / snapUnits) * snapUnits;

  // Played during the count-in, and not just early for the first beat.
  if (start < 0) {
    return null;
  }

  const length = Math.max(snapUnits, Math.round((to - from) / snapUnits) * snapUnits);
  const at = Math.max(0, start % songUnits);
  return { voiceId, note: { at, length: Math.min(length, songUnits - at), pitch, params }, isAhead: start > to };
}
