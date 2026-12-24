import type { MachineId } from "@ochoit/engine";
import { gameBoyConsole } from "./gameboy";
import type { ConsoleModel } from "./model";
import { nesConsole } from "./nes";

export const consoles: Record<MachineId, ConsoleModel> = {
  nes: nesConsole,
  gameboy: gameBoyConsole,
};
