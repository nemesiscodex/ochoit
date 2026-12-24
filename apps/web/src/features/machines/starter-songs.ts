import {
  createSong,
  getInitialParams,
  getMachine,
  layNotes,
  getSongUnits,
  parseNoteName,
  setTrack,
  UNITS_PER_STEP,
  type MachineId,
  type Note,
  type Params,
  type Song,
} from "@ochoit/engine";

/** Notes as "step pitch length", steps from 0. Pitch is a note name, or a row number on a voice without notes. */
type Line = { notes: string; params?: Params };

function writeSong(machine: MachineId, info: Partial<Song>, voices: Record<string, readonly Line[]>): Song {
  const { spec } = getMachine(machine);
  const base = { ...createSong(machine), ...info };

  return Object.entries(voices).reduce((song, [voiceId, lines]) => {
    const voice = spec.voices.find((candidate) => candidate.id === voiceId)!;
    const notes = lines.flatMap(({ notes: text, params }) =>
      text
        .trim()
        .split(/\s*,\s*/)
        .map((entry): Note => {
          const [at, pitch, length] = entry.split(/\s+/) as [string, string, string | undefined];
          return {
            at: Math.round(Number(at) * UNITS_PER_STEP),
            length: Math.round(Number(length ?? 1) * UNITS_PER_STEP),
            pitch: /^\d+$/.test(pitch) ? Number(pitch) : parseNoteName(pitch),
            params: { ...getInitialParams(voice), ...params },
          };
        }),
    );
    return setTrack(song, voiceId, { notes: layNotes([], notes, getSongUnits(song)) });
  }, base);
}

function every(steps: number, from: number, to: number, pitch: string | number, length = 1) {
  const entries: string[] = [];

  for (let step = from; step < to; step += steps) {
    entries.push(`${step} ${pitch} ${length}`);
  }

  return entries.join(", ");
}

/** One bar of octave bass per root, in eighth notes. */
function octaveBass(roots: readonly string[], stepsPerBar: number) {
  return roots
    .flatMap((root, bar) => {
      const up = root.replace(/\d/, (octave) => String(Number(octave) + 1));
      return Array.from({ length: stepsPerBar }, (_, step) => `${bar * stepsPerBar + step} ${step % 2 === 0 ? root : up} 1`);
    })
    .join(", ");
}

export const nesStarter = writeSong(
  "nes",
  { title: "Starter loop", author: "Ochoit", bpm: 132, steps: 64 },
  {
    pulse1: [
      {
        params: { duty: 1, volume: 12, fade: 4 },
        notes:
          "0 E5 2, 2 A5 2, 4 C6 3, 7 B5 1, 8 A5 2, 10 E5 2, 12 G5 3, 16 F5 2, 18 A5 2, 20 C6 3, 23 D6 1, 24 C6 2, 26 A5 2, 28 F5 3, 32 E5 2, 34 G5 2, 36 C6 3, 39 D6 1, 40 E6 2, 42 C6 2, 44 G5 3, 48 D6 2, 50 B5 2, 52 G5 3, 55 A5 1, 56 B5 4",
      },
      { params: { duty: 1, volume: 12, vibrato: 2 }, notes: "60 E5 4" },
    ],
    pulse2: [
      { params: { duty: 0, volume: 7, arp: 3, fade: 6 }, notes: "0 A4 6, 6 A4 4, 10 A4 6" },
      {
        params: { duty: 0, volume: 7, arp: 2, fade: 6 },
        notes: "16 F4 6, 22 F4 4, 26 F4 6, 32 C5 6, 38 C5 4, 42 C5 6, 48 G4 6, 54 G4 4, 58 G4 6",
      },
    ],
    triangle: [
      {
        notes:
          "2 A2 2, 6 A3 2, 10 A2 2, 14 E3 2, 18 F2 2, 22 F3 2, 26 F2 2, 30 C3 2, 34 C3 2, 38 C4 2, 42 C3 2, 46 G3 2, 50 G2 2, 54 G3 2, 58 G2 2, 62 D3 2",
      },
      { params: { slide: 2 }, notes: `${every(8, 0, 64, "C4")}, ${every(8, 5, 64, "C4")}` },
    ],
    noise: [
      { params: { volume: 11, fade: 1 }, notes: every(8, 4, 64, 11, 2) },
      { params: { volume: 4, fade: 1 }, notes: every(4, 2, 64, 14) },
      { params: { volume: 5, fade: 1, mode: 1 }, notes: "15 13, 31 13, 47 13, 62 13, 63 14" },
    ],
  },
);

/** Korobeiniki is a Russian folk song from the 1860s. */
export const gameBoyStarter = writeSong(
  "gameboy",
  { title: "Korobeiniki", author: "Folk song, arranged for Ochoit", bpm: 148, stepsPerBeat: 2, steps: 64 },
  {
    pulse1: [
      {
        params: { duty: 2, volume: 13, envelope: -4, pan: 1 },
        notes:
          "0 E5 2, 2 B4 1, 3 C5 1, 4 D5 2, 6 C5 1, 7 B4 1, 8 A4 2, 10 A4 1, 11 C5 1, 12 E5 2, 14 D5 1, 15 C5 1, 16 B4 3, 19 C5 1, 20 D5 2, 22 E5 2, 24 C5 2, 26 A4 2, 28 A4 3, 33 D5 2, 35 F5 1, 36 A5 2, 38 G5 1, 39 F5 1, 40 E5 3, 43 C5 1, 44 E5 2, 46 D5 1, 47 C5 1, 48 B4 2, 50 B4 1, 51 C5 1, 52 D5 2, 54 E5 2, 56 C5 2, 58 A4 2, 60 A4 3",
      },
    ],
    pulse2: [
      {
        params: { duty: 1, volume: 8, envelope: -3, pan: 2 },
        notes:
          "0 B4 2, 2 G#4 1, 3 A4 1, 4 B4 2, 6 A4 1, 7 G#4 1, 8 E4 2, 10 E4 1, 11 A4 1, 12 C5 2, 14 B4 1, 15 A4 1, 16 G#4 3, 19 A4 1, 20 B4 2, 22 C5 2, 24 A4 2, 26 E4 2, 28 E4 3, 33 F4 2, 35 A4 1, 36 C5 2, 38 B4 1, 39 A4 1, 40 G4 3, 43 E4 1, 44 G4 2, 46 F4 1, 47 E4 1, 48 G#4 2, 50 G#4 1, 51 A4 1, 52 B4 2, 54 C5 2, 56 A4 2, 58 E4 2, 60 E4 3",
      },
    ],
    wave: [{ params: { wave: 0, level: 1 }, notes: octaveBass(["E2", "A2", "E2", "A2", "D2", "C2", "E2", "A2"], 8) }],
    noise: [
      { params: { volume: 9, envelope: -1 }, notes: every(4, 2, 64, 21) },
      { params: { volume: 4, envelope: -1, pan: 0 }, notes: every(2, 1, 64, 30) },
    ],
  },
);
