import { parseSongText, serializeSong, type MachineId, type Song } from "@ochoit/engine";

const keyFor = (machineId: MachineId) => `ochoit.song.${machineId}`;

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
