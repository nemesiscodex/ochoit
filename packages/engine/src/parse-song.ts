import { z } from "zod";

import {
  getInitialParams,
  getPitchRange,
  isControlValue,
  type Banks,
  type MachineSpec,
  type VoiceSpec,
} from "./machine";
import { getMachine, type MachineId } from "./machines";
import { BPM_RANGE, getSongUnits, layNotes, MAX_STEPS, MIN_STEPS, UNITS_PER_STEP, type Note, type Song } from "./song";

const noteSchema = z.object({
  at: z.number().int().nonnegative(),
  length: z.number().int().positive(),
  pitch: z.number().int(),
  params: z.record(z.string(), z.number()),
});

const songSchema = z.object({
  title: z.string().max(80),
  author: z.string().max(80),
  bpm: z.number().int().min(BPM_RANGE.min).max(BPM_RANGE.max),
  stepsPerBeat: z.number().int().min(1).max(8),
  steps: z.number().int().min(MIN_STEPS).max(MAX_STEPS),
  speaker: z.boolean(),
  voices: z.record(
    z.string(),
    z.object({ muted: z.boolean(), solo: z.boolean(), notes: z.array(noteSchema).max(MAX_STEPS * UNITS_PER_STEP) }),
  ),
  banks: z.object({
    samples: z.array(
      z.object({ name: z.string().max(80), rate: z.number().int().nonnegative(), bytes: z.instanceof(Uint8Array) }),
    ),
    waves: z.array(z.object({ name: z.string().max(80), points: z.array(z.number().int().nonnegative()) })),
  }),
});

/** Checks data from outside against the machine it was written for. */
export function parseSong(machine: MachineId, input: unknown): Song {
  const { spec } = getMachine(machine);
  const result = songSchema.safeParse(input);

  if (!result.success) {
    const where = result.error.issues[0]?.path.join(" ") ?? "";
    throw new Error(`This song is damaged${where === "" ? "" : `: ${where} has a value Ochoit cannot use`}.`);
  }

  const song = result.data;
  const units = getSongUnits(song);

  return {
    ...song,
    machine,
    voices: Object.fromEntries(
      spec.voices.map((voice) => {
        const track = song.voices[voice.id] ?? { muted: false, solo: false, notes: [] };
        const notes = track.notes.map((note) => parseNote(note, voice, spec));
        return [voice.id, { ...track, notes: layNotes([], notes, units) }];
      }),
    ),
    banks: parseBanks(song.banks, spec),
  };
}

function parseNote(note: Note, voice: VoiceSpec, spec: MachineSpec): Note {
  const { low, high } = getPitchRange(voice);

  if (note.pitch < low || note.pitch > high) {
    throw new Error(`${voice.name} has a note the ${spec.name} cannot play.`);
  }

  const params = getInitialParams(voice);

  for (const control of voice.controls) {
    const value = note.params[control.id];

    if (value === undefined) {
      continue;
    }

    if (!isControlValue(control, value, spec.banks)) {
      throw new Error(`${voice.name} has a ${control.label.toLowerCase()} the ${spec.name} does not have.`);
    }

    params[control.id] = value;
  }

  return { ...note, params };
}

function parseBanks(banks: Banks, spec: MachineSpec): Banks {
  const { samples, waves } = spec.banks;

  if (banks.samples.length > (samples?.slots ?? 0)) {
    throw new Error(`The ${spec.name} holds ${samples?.slots ?? 0} samples.`);
  }

  for (const sample of banks.samples) {
    if (samples !== undefined && (sample.bytes.length > samples.maxBytes || sample.rate >= samples.rates.length)) {
      throw new Error(`The sample "${sample.name}" does not fit in the ${spec.name}.`);
    }
  }

  if (waves === undefined) {
    return { samples: banks.samples, waves: [] };
  }

  for (const wave of banks.waves) {
    if (wave.points.length !== waves.length || wave.points.some((point) => point > waves.max)) {
      throw new Error(`The wave "${wave.name}" is not the shape the ${spec.name} plays.`);
    }
  }

  return {
    samples: banks.samples,
    waves: waves.presets.map((preset, slot) => banks.waves[slot] ?? preset),
  };
}
