import { parseSongText, serializeSong, type MachineId, type Song } from "@ochoit/engine";

const keyFor = (machineId: MachineId) => `ochoit.song.${machineId}`;
const replacedKeyFor = (machineId: MachineId) => `ochoit.replaced.${machineId}`;

/** The song left open on a machine, or null when there is none or this browser blocks storage. */
export function loadSavedSong(machineId: MachineId): Song | null {
  try {
    const text = localStorage.getItem(keyFor(machineId));
    const song = text === null ? null : parseSongText(text);
    return song?.machine === machineId ? song : null;
  } catch {
    return null;
  }
}

export function saveSong(song: Song) {
  try {
    localStorage.setItem(keyFor(song.machine), serializeSong(song));
  } catch {
    // Without storage the song still lives in this tab, and Share and Save file still work.
  }
}

/**
 * Saves a song opened from a link in place of the visitor's own, and keeps theirs aside so Undo can still bring it back
 * after a reload. Opening a second link does not push their song out.
 */
export function saveLinkedSong(linked: Song) {
  const own = loadSavedSong(linked.machine);

  try {
    const aside = readReplaced(linked.machine);
    const isOwn = own !== null && serializeSong(own) !== aside?.linked;

    localStorage.setItem(
      replacedKeyFor(linked.machine),
      JSON.stringify({ own: isOwn ? serializeSong(own) : (aside?.own ?? null), linked: serializeSong(linked) }),
    );
  } catch {
    // Undo still works until the page closes.
  }

  saveSong(linked);
}

/** The visitor's own song that a link last replaced. */
export function loadReplacedSong(machineId: MachineId): Song | null {
  try {
    const own = readReplaced(machineId)?.own;
    const song = typeof own === "string" ? parseSongText(own) : null;
    return song?.machine === machineId ? song : null;
  } catch {
    return null;
  }
}

function readReplaced(machineId: MachineId): { own: unknown; linked: unknown } | null {
  const value: unknown = JSON.parse(localStorage.getItem(replacedKeyFor(machineId)) ?? "null");
  return typeof value === "object" && value !== null && "own" in value && "linked" in value ? value : null;
}
