import type { Machine } from "../machine";
import { gameBoy } from "./gameboy";
import { nes } from "./nes";

/** Every machine, in the order the shelf shows them. Adding one here is what makes it exist in the app. */
export const machines = [nes, gameBoy] as const satisfies readonly Machine[];

export type MachineId = (typeof machines)[number]["spec"]["id"];

export function isMachineId(value: unknown): value is MachineId {
  return machines.some((machine) => machine.spec.id === value);
}

export function getMachine(id: MachineId): Machine<MachineId> {
  const machine = machines.find((candidate) => candidate.spec.id === id);

  if (machine === undefined) {
    throw new Error(`Unknown machine "${id}".`);
  }

  return machine;
}
