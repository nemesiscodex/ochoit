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

type OpenNote = { voiceId: string; pitch: number; params: Params; from: number };

/**
 * Turns keys pressed over a running loop into notes. Positions are song units that keep growing across loops, so a
 * key held over the loop point still has a length.
 */
export class TakeRecorder {
  private open: OpenNote[] = [];

  /** Ends the note already sounding on that voice, since the hardware plays one at a time. */
  press(voiceId: string, pitch: number, params: Params, at: number, options: TakeOptions): TakenNote | null {
    const replaced = this.closeVoice(voiceId, at, options);
    this.open.push({ voiceId, pitch, params, from: at });
    return replaced;
  }

  release(voiceId: string, pitch: number, at: number, options: TakeOptions): TakenNote | null {
    const index = this.open.findIndex((note) => note.voiceId === voiceId && note.pitch === pitch);
    return index === -1 ? null : this.close(index, at, options);
  }

  releaseAll(at: number, options: TakeOptions): TakenNote[] {
    const notes: TakenNote[] = [];

    while (this.open.length > 0) {
      const note = this.close(0, at, options);

      if (note !== null) {
        notes.push(note);
      }
    }

    return notes;
  }

  private closeVoice(voiceId: string, at: number, options: TakeOptions) {
    const index = this.open.findIndex((note) => note.voiceId === voiceId);
    return index === -1 ? null : this.close(index, at, options);
  }

  private close(index: number, to: number, { songUnits, snapUnits }: TakeOptions): TakenNote | null {
    const [{ voiceId, pitch, params, from }] = this.open.splice(index, 1) as [OpenNote];
    const start = Math.round(from / snapUnits) * snapUnits;

    // Played during the count-in, and not just early for the first beat.
    if (start < 0) {
      return null;
    }

    const length = Math.max(snapUnits, Math.round((to - from) / snapUnits) * snapUnits);
    const at = Math.max(0, start % songUnits);
    return { voiceId, note: { at, length: Math.min(length, songUnits - at), pitch, params } };
  }
}

export type TakeOptions = { songUnits: number; snapUnits: number };
export type TakenNote = { voiceId: string; note: Note };
