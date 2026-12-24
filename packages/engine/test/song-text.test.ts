import { createDefaultSongDocument, serializeSongShareText, buildSongShareUrl } from "ochoit-lib";
import { describe, expect, it } from "vitest";

import {
  createSong,
  createSongLink,
  encodeDpcm,
  getInitialParams,
  getMachine,
  parseSongText,
  readSongFromHash,
  serializeSong,
  setTrack,
  UNITS_PER_STEP,
  type MachineId,
  type Song,
} from "../src";

function createFullSong(machine: MachineId): Song {
  const { spec } = getMachine(machine);
  const song = spec.voices.reduce(
    (current, voice) =>
      setTrack(current, voice.id, {
        muted: voice === spec.voices[0],
        notes: [
          {
            at: 5,
            length: 40,
            pitch: voice.keys.kind === "notes" ? 60 : 3,
            params: getInitialParams(voice),
          },
        ],
      }),
    { ...createSong(machine), title: "Boss / rush ñ", author: "j", bpm: 151 },
  );

  return spec.banks.samples === undefined
    ? song
    : { ...song, banks: { ...song.banks, samples: [encodeDpcm("kick", [0, 0.5, 1, 0.5, 0, -1, 0, 0.3], 8000)] } };
}

describe.each(["nes", "gameboy"] as const)("%s songs", (machine) => {
  const song = createFullSong(machine);

  it("survive a link", () => {
    const link = createSongLink("https://example.test", song);

    expect(readSongFromHash(new URL(link).hash)).toEqual(song);
    expect(parseSongText(link)).toEqual(song);
  });

  it("survive a file", () => {
    expect(parseSongText(serializeSong(song))).toEqual(song);
  });
});

describe("data from outside", () => {
  const saved = () => JSON.parse(serializeSong(createFullSong("nes")));

  it("returns null when the address has no song", () => {
    expect(readSongFromHash("")).toBeNull();
    expect(readSongFromHash("#other=1")).toBeNull();
  });

  it.each([
    ["a cut-off link", () => readSongFromHash("#song=o2.q1Yq"), /incomplete or damaged/],
    ["a cut-off old link", () => readSongFromHash("#song=v5.abc"), /incomplete or damaged/],
    ["plain words", () => parseSongText("hello"), /not an Ochoit song/],
    ["a machine we lack", () => parseSongText(JSON.stringify({ ...saved(), machine: "zx" })), /does not have: zx/],
    [
      "a note the chip cannot reach",
      () => {
        const song = saved();
        song.voices.pulse1.notes[0][2] = 12;
        return parseSongText(JSON.stringify(song));
      },
      /cannot play/,
    ],
    [
      "a control value the chip lacks",
      () => {
        const song = saved();
        song.voices.pulse1.notes[0][3] = 9;
        return parseSongText(JSON.stringify(song));
      },
      /does not have/,
    ],
  ])("explains %s", (_, read, message) => {
    expect(read).toThrow(message);
  });

  it("fills in a control that did not exist when the song was saved", () => {
    const song = saved();
    song.voices.pulse1.params = ["duty"];
    song.voices.pulse1.notes = [[0, 24, 60, 1]];

    expect(parseSongText(JSON.stringify(song)).voices.pulse1!.notes[0]!.params).toMatchObject({ duty: 1, volume: 12 });
  });
});

describe("songs from the first Ochoit", () => {
  const old = createDefaultSongDocument();

  it("open from an old link and from old song text alike", () => {
    const fromLink = readSongFromHash(new URL(buildSongShareUrl("https://example.test/", old)).hash)!;
    const fromText = parseSongText(serializeSongShareText(old));

    expect(fromLink.machine).toBe("nes");
    expect(fromLink.voices).toEqual(fromText.voices);
    expect(fromLink).toMatchObject({ bpm: 136, steps: 16, stepsPerBeat: 4 });
  });

  it("keep every note where it was, with its pitch and duty", () => {
    const song = parseSongText(serializeSongShareText(old));

    expect(song.voices.pulse1!.notes.map((note) => [note.at / UNITS_PER_STEP, note.pitch, note.params.duty])).toEqual([
      [0, 72, 0],
      [4, 76, 1],
      [8, 79, 2],
      [12, 76, 1],
    ]);
    expect(song.voices.noise!.notes).toHaveLength(8);
    expect(song.voices.noise!.notes[0]).toMatchObject({ pitch: 12, params: { mode: 1 } });
    expect(song.voices.sample!.notes).toHaveLength(2);
    expect(song.banks.samples).toHaveLength(1);
  });

  it("lift notes the chip cannot reach by whole octaves", () => {
    const low = structuredClone(old);
    low.tracks.pulse1.steps[0]!.note = "C1";

    expect(parseSongText(serializeSongShareText(low)).voices.pulse1!.notes[0]!.pitch).toBe(36);
  });
});
