import type { MachineId } from "@ochoit/engine";

const STORAGE_KEY = "ochoit.intro.seen";

/** Covers browsers that block storage: the intro then plays once per page load instead of on every visit to a machine. */
const seenThisLoad = new Set<string>();

function readStored(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function hasSeenIntro(machineId: MachineId): boolean {
  return seenThisLoad.has(machineId) || readStored().includes(machineId);
}

export function markIntroSeen(machineId: MachineId): void {
  seenThisLoad.add(machineId);

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...new Set([...readStored(), machineId])]));
  } catch {
    // `seenThisLoad` already remembers it for this page load.
  }
}
