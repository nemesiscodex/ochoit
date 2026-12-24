import type { Banks, Params } from "./machine";
import { getMachine, type MachineId } from "./machines";

/** Positions and lengths are whole units. A grid step has 24, enough for free timing and triplets. */
export const UNITS_PER_STEP = 24;
export const MIN_STEPS = 4;
export const MAX_STEPS = 128;
export const BPM_RANGE = { min: 30, max: 300 } as const;

export type Note = {
  at: number;
  length: number;
  pitch: number;
  params: Params;
};

export type VoiceTrack = {
  muted: boolean;
  solo: boolean;
  /** In order and never overlapping, because a hardware voice plays one note at a time. */
  notes: readonly Note[];
};

export type Song = {
  machine: MachineId;
  title: string;
  author: string;
  bpm: number;
  stepsPerBeat: number;
  steps: number;
  speaker: boolean;
  voices: Readonly<Record<string, VoiceTrack>>;
  banks: Banks;
};

export function createSong(machine: MachineId): Song {
  const { spec } = getMachine(machine);

  return {
    machine,
    title: "",
    author: "",
    bpm: 120,
    stepsPerBeat: 4,
    steps: 32,
    speaker: false,
    voices: Object.fromEntries(spec.voices.map((voice) => [voice.id, { muted: false, solo: false, notes: [] }])),
    banks: { samples: [], waves: spec.banks.waves?.presets ?? [] },
  };
}

export function getSongUnits(song: Pick<Song, "steps">) {
  return song.steps * UNITS_PER_STEP;
}

export function getUnitsPerSecond(song: Pick<Song, "bpm" | "stepsPerBeat">) {
  return (song.bpm / 60) * song.stepsPerBeat * UNITS_PER_STEP;
}

export function getSongSeconds(song: Song) {
  return getSongUnits(song) / getUnitsPerSecond(song);
}

export function getTrack(song: Song, voiceId: string): VoiceTrack {
  const track = song.voices[voiceId];

  if (track === undefined) {
    throw new Error(`The ${song.machine} has no voice called "${voiceId}".`);
  }

  return track;
}

/** Which voices are silent: a muted voice always is, and any solo silences the rest. */
export function getMutedMask(song: Song) {
  const { voices } = getMachine(song.machine).spec;
  const anySolo = voices.some((voice) => getTrack(song, voice.id).solo);

  return voices.reduce((mask, voice, index) => {
    const track = getTrack(song, voice.id);
    return track.muted || (anySolo && !track.solo) ? mask | (1 << index) : mask;
  }, 0);
}

export function isSongEmpty(song: Song) {
  return Object.values(song.voices).every((track) => track.notes.length === 0);
}

/** Adds notes to a voice. A note already there is cut short where a new one starts, or removed when covered. */
export function layNotes(existing: readonly Note[], added: readonly Note[], songUnits: number): Note[] {
  let notes = [...existing];

  for (const note of added) {
    const at = Math.min(Math.max(0, note.at), songUnits - 1);
    const placed = { ...note, at, length: Math.max(1, Math.min(note.length, songUnits - at)) };
    const end = placed.at + placed.length;

    notes = notes.flatMap((other) => {
      const otherEnd = other.at + other.length;

      if (otherEnd <= placed.at || other.at >= end) {
        return [other];
      }

      return other.at < placed.at ? [{ ...other, length: placed.at - other.at }] : [];
    });
    notes.push(placed);
  }

  return notes.sort((a, b) => a.at - b.at);
}

export function setTrack(song: Song, voiceId: string, changes: Partial<VoiceTrack>): Song {
  return { ...song, voices: { ...song.voices, [voiceId]: { ...getTrack(song, voiceId), ...changes } } };
}

/** Shorter loops cut what no longer fits. */
export function resizeSong(song: Song, steps: number): Song {
  const nextSteps = Math.min(MAX_STEPS, Math.max(MIN_STEPS, Math.round(steps)));
  const units = nextSteps * UNITS_PER_STEP;

  return {
    ...song,
    steps: nextSteps,
    voices: mapTracks(song, (track) =>
      track.notes
        .filter((note) => note.at < units)
        .map((note) => (note.at + note.length > units ? { ...note, length: units - note.at } : note)),
    ),
  };
}

/** Doubles the loop and copies the music into the new half. */
export function doubleSong(song: Song): Song {
  if (song.steps * 2 > MAX_STEPS) {
    return song;
  }

  const units = getSongUnits(song);

  return {
    ...song,
    steps: song.steps * 2,
    voices: mapTracks(song, (track) => [
      ...track.notes,
      ...track.notes.map((note) => ({ ...note, at: note.at + units })),
    ]),
  };
}

function mapTracks(song: Song, getNotes: (track: VoiceTrack) => Note[]) {
  return Object.fromEntries(
    Object.entries(song.voices).map(([id, track]) => [id, { ...track, notes: getNotes(track) }]),
  );
}
