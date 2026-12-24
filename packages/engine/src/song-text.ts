import { parseSongShareText, parseSongSharePayload } from "ochoit-lib";
import { deflateRaw, Inflate } from "pako";
import { z } from "zod";

import { convertLegacySong } from "./legacy";
import { getMachine, isMachineId } from "./machines";
import { parseSong } from "./parse-song";
import { getTrack, type Song } from "./song";

const linkPrefix = "o2.";
const hashKey = "song";
/** Far above any real song, and far below what would hang the page. */
const maxInflatedBytes = 4_000_000;

/**
 * The saved form of a song. Notes are short arrays: start, length, pitch, then one value per name in `params`, so a
 * machine can gain a control later without breaking songs already saved.
 */
const savedSongSchema = z.object({
  ochoit: z.literal(2),
  machine: z.string(),
  title: z.string(),
  author: z.string(),
  bpm: z.number(),
  stepsPerBeat: z.number(),
  steps: z.number(),
  speaker: z.boolean(),
  voices: z.record(
    z.string(),
    z.object({
      muted: z.boolean().default(false),
      solo: z.boolean().default(false),
      params: z.array(z.string()),
      notes: z.array(z.array(z.number()).min(3)),
    }),
  ),
  samples: z.array(z.object({ name: z.string(), rate: z.number(), bytes: z.string() })),
  waves: z.array(z.object({ name: z.string(), points: z.array(z.number()) })),
});

type SavedSong = z.infer<typeof savedSongSchema>;

export function serializeSong(song: Song): string {
  const { spec } = getMachine(song.machine);
  const saved: SavedSong = {
    ochoit: 2,
    machine: song.machine,
    title: song.title,
    author: song.author,
    bpm: song.bpm,
    stepsPerBeat: song.stepsPerBeat,
    steps: song.steps,
    speaker: song.speaker,
    voices: Object.fromEntries(
      spec.voices.map((voice) => {
        const { muted, solo, notes } = getTrack(song, voice.id);
        const params = voice.controls.map((control) => control.id);
        return [
          voice.id,
          {
            muted,
            solo,
            params,
            notes: notes.map((note) => [
              note.at,
              note.length,
              note.pitch,
              ...voice.controls.map((control) => note.params[control.id] ?? control.initial),
            ]),
          },
        ];
      }),
    ),
    samples: song.banks.samples.map(({ name, rate, bytes }) => ({ name, rate, bytes: toBase64Url(bytes) })),
    waves: song.banks.waves.map(({ name, points }) => ({ name, points: [...points] })),
  };

  return JSON.stringify(saved);
}

/** Reads a saved song, or song text from the first Ochoit. Throws a message fit to show the user. */
export function parseSongText(text: string): Song {
  const trimmed = text.trim();

  if (trimmed.startsWith("!")) {
    return convertLegacySong(parseSongShareText(trimmed));
  }

  if (trimmed.startsWith("{")) {
    return parseSaved(trimmed);
  }

  const link = /[#&]song=([^&\s]+)/.exec(trimmed);

  if (link !== null) {
    return parseSongPayload(link[1]!);
  }

  throw new Error("This is not an Ochoit song.");
}

function parseSaved(text: string): Song {
  let json: unknown;

  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("This is not an Ochoit song.");
  }

  const result = savedSongSchema.safeParse(json);

  if (!result.success) {
    throw new Error("This is not an Ochoit song.");
  }

  const { machine, samples, waves, voices, ...rest } = result.data;

  if (!isMachineId(machine)) {
    throw new Error(`This song needs a machine this version of Ochoit does not have: ${machine.slice(0, 40)}.`);
  }

  return parseSong(machine, {
    ...rest,
    voices: Object.fromEntries(
      Object.entries(voices).map(([id, { muted, solo, params, notes }]) => [
        id,
        {
          muted,
          solo,
          notes: notes.map(([at, length, pitch, ...values]) => ({
            at,
            length,
            pitch,
            params: Object.fromEntries(params.slice(0, values.length).map((param, index) => [param, values[index]])),
          })),
        },
      ]),
    ),
    banks: { samples: samples.map((sample) => ({ ...sample, bytes: fromBase64Url(sample.bytes) })), waves },
  });
}

/** The address of a song. It holds the whole song, so nothing is stored on a server. */
export function createSongLink(origin: string, song: Song): string {
  return `${origin}/#${hashKey}=${linkPrefix}${toBase64Url(deflateRaw(serializeSong(song), { level: 9 }))}`;
}

/** The song in a page address, from this version or the first one. Null when the address carries none. */
export function readSongFromHash(hash: string): Song | null {
  const payload = new URLSearchParams(hash.replace(/^#/, "")).get(hashKey);
  return payload === null || payload === "" ? null : parseSongPayload(payload);
}

function parseSongPayload(payload: string): Song {
  try {
    if (!payload.startsWith(linkPrefix)) {
      return convertLegacySong(parseSongSharePayload(payload));
    }
  } catch {
    throw new Error("This song link is incomplete or damaged.");
  }

  return parseSaved(inflateText(fromBase64Url(payload.slice(linkPrefix.length))));
}

function inflateText(bytes: Uint8Array): string {
  const inflate = new Inflate({ raw: true });
  const decoder = new TextDecoder();
  let text = "";
  let finished = false;

  inflate.onData = (chunk) => {
    // A tiny link can unpack to gigabytes, so stop while unpacking and not after.
    if (text.length > maxInflatedBytes) {
      throw new Error("This song is too large to open.");
    }

    text += decoder.decode(typeof chunk === "string" ? new TextEncoder().encode(chunk) : new Uint8Array(chunk), {
      stream: true,
    });
  };

  // A cut-off link unpacks without an error and simply never reaches its end.
  inflate.onEnd = (status) => {
    finished = status === 0;
  };
  inflate.push(bytes, true);

  if (!finished) {
    throw new Error("This song link is incomplete or damaged.");
  }

  return text;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(text: string): Uint8Array {
  try {
    return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (character) =>
      character.charCodeAt(0),
    );
  } catch {
    throw new Error("This song link is incomplete or damaged.");
  }
}
