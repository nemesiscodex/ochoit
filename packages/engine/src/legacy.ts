import type { PulseTrack, SampleTrack, SerializedSampleAsset, SongDocument, TriangleTrack } from "ochoit-lib";

import { getInitialParams, getPitchRange, type Params, type SampleSlot, type VoiceSpec } from "./machine";
import { getMachine } from "./machines";
import { dpcmRates, encodeDpcm, getBestDpcmRate } from "./machines/nes/dpcm";
import { parseNoteName } from "./pitch";
import { BPM_RANGE, createSong, layNotes, getSongUnits, UNITS_PER_STEP, type Note, type Song } from "./song";

const emptyTitle = "(No name)";
const emptyAuthor = "(Anonymous)";
const dutyIndexes = new Map([
  [0.125, 0],
  [0.25, 1],
  [0.5, 2],
  [0.75, 3],
]);

/**
 * Turns a song from the first Ochoit into an NES song. That version could do things the chip cannot, so those are
 * moved to the nearest thing it can: triangle volume is dropped, very low notes go up an octave, and samples become
 * 1-bit.
 */
export function convertLegacySong(old: SongDocument): Song {
  const song: Song = {
    ...createSong("nes"),
    title: old.meta.name === emptyTitle ? "" : old.meta.name,
    author: old.meta.author === emptyAuthor ? "" : old.meta.author,
    bpm: Math.min(BPM_RANGE.max, Math.max(BPM_RANGE.min, old.transport.bpm)),
    stepsPerBeat: old.transport.stepsPerBeat,
    steps: old.transport.loopLength,
    speaker: old.mixer.oldSpeakerMode,
  };
  const units = getSongUnits(song);
  const samples = convertSamples(old);
  const voice = (id: string) => getMachine("nes").spec.voices.find((candidate) => candidate.id === id)!;
  const track = (id: keyof SongDocument["tracks"], notes: Note[]) => ({
    muted: old.tracks[id].muted,
    solo: old.tracks[id].solo,
    notes: layNotes([], notes, units),
  });

  return {
    ...song,
    voices: {
      pulse1: track("pulse1", convertPulse(old.tracks.pulse1, voice("pulse1"))),
      pulse2: track("pulse2", convertPulse(old.tracks.pulse2, voice("pulse2"))),
      triangle: track("triangle", convertTriangle(old.tracks.triangle, voice("triangle"))),
      noise: track(
        "noise",
        old.tracks.noise.steps.flatMap((step, index) =>
          createNote(voice("noise"), {
            enabled: step.enabled,
            index,
            length: 1,
            pitch: 15 - step.periodIndex,
            volume: step.volume * old.tracks.noise.volume,
            params: { mode: step.mode === "short" ? 1 : 0, fade: 1 },
          }),
        ),
      ),
      sample: track("sample", convertSampleSteps(old.tracks.sample, old, samples, voice("sample"))),
    },
    banks: { samples: samples.map(({ slot }) => slot), waves: [] },
  };
}

function convertPulse(track: PulseTrack, voice: VoiceSpec) {
  return track.steps.flatMap((step, index) =>
    createNote(voice, {
      enabled: step.enabled,
      index,
      length: step.length,
      pitch: fitPitch(parseNoteName(step.note), voice),
      volume: step.volume * track.volume,
      params: { duty: dutyIndexes.get(step.duty) ?? 2 },
    }),
  );
}

function convertTriangle(track: TriangleTrack, voice: VoiceSpec) {
  return track.steps.flatMap((step, index) =>
    createNote(voice, {
      enabled: step.enabled,
      index,
      length: step.length,
      pitch: fitPitch(parseNoteName(step.note), voice),
      volume: step.volume * track.volume,
      params: {},
    }),
  );
}

function convertSampleSteps(
  track: SampleTrack,
  old: SongDocument,
  samples: ReturnType<typeof convertSamples>,
  voice: VoiceSpec,
) {
  return track.steps.flatMap((step, index) => {
    const slot = samples.findIndex(({ asset }) => asset.id === step.sampleId);
    const sample = samples[slot];

    if (sample === undefined) {
      return [];
    }

    const hz = dpcmRates[sample.slot.rate]! * getSpeed(step, sample.asset, old);
    const pitch = dpcmRates.reduce(
      (best, rate, row) => (Math.abs(rate - hz) < Math.abs(dpcmRates[best]! - hz) ? row : best),
      0,
    );

    return createNote(voice, {
      enabled: step.enabled,
      index,
      length: 1,
      pitch,
      volume: step.volume * track.volume,
      params: { sample: slot },
    });
  });
}

function createNote(
  voice: VoiceSpec,
  step: { enabled: boolean; index: number; length: number; pitch: number; volume: number; params: Params },
): Note[] {
  if (!step.enabled || step.volume <= 0) {
    return [];
  }

  const params = { ...getInitialParams(voice), ...step.params };

  if (voice.velocityControl !== undefined) {
    params[voice.velocityControl] = Math.max(1, Math.round(step.volume * 15));
  }

  return [{ at: step.index * UNITS_PER_STEP, length: step.length * UNITS_PER_STEP, pitch: step.pitch, params }];
}

function fitPitch(pitch: number, voice: VoiceSpec) {
  const { low, high } = getPitchRange(voice);
  let fitted = pitch;

  while (fitted < low) fitted += 12;
  while (fitted > high) fitted -= 12;

  return fitted;
}

/** The old "inspired" mode pitched clips by note. Its "authentic" mode only changed their quality. */
function getSpeed(step: SampleTrack["steps"][number], asset: SerializedSampleAsset, old: SongDocument) {
  return old.meta.engineMode === "authentic"
    ? 1
    : 2 ** ((parseNoteName(step.note) - parseNoteName(asset.baseNote)) / 12);
}

function convertSamples(old: SongDocument): { asset: SerializedSampleAsset; slot: SampleSlot }[] {
  return old.samples.map((asset) => {
    const pcm = asset.pcm.slice(asset.trim.startFrame, asset.trim.endFrame);
    const topSpeed = old.tracks.sample.steps.reduce(
      (top, step) => (step.enabled && step.sampleId === asset.id ? Math.max(top, getSpeed(step, asset, old)) : top),
      1,
    );
    // Leave room above the clip's own rate for the fastest step that plays it.
    const roomyRate = dpcmRates.findLastIndex((rate) => rate * topSpeed <= dpcmRates.at(-1)! * 1.03);
    const rate = Math.min(Math.max(0, roomyRate), getBestDpcmRate(pcm.length / asset.sampleRate));

    return { asset, slot: encodeDpcm(asset.name.slice(0, 80), pcm, asset.sampleRate, rate) };
  });
}
