import type { Group } from "three";
import type { SoundChip } from "../board";
import type { Vec3 } from "../geometry";

/** A closed console standing on the floor at y = 0, its front towards +z. */
export interface ConsoleParts {
  /** Everything that stays: the lower or back shell, the board and its parts. */
  base: Group;
  /** The half of the shell that comes off. Its closed pose is the group's origin. */
  lid: Group;
  /** Where the board's origin sits in the console, and how it is turned. */
  board: { group: Group; chip: SoundChip };
  /** The closed console's size, which the camera frames. */
  size: Vec3;
}

/** What the film needs from a machine. Everything else (beats, camera, light) is shared. */
export interface ConsoleModel {
  /** The editor's screen colour. The film ends on a frame filled with exactly this. */
  screenColor: string;
  /** The studio: the pool of light under the console, and the dark it fades into. */
  floor: { lit: string; dark: string };
  /** The direction from the console to the camera in the first frame. */
  heroFrom: Vec3;
  /** The direction to the camera once the shell is open. */
  openFrom: Vec3;
  /** The lid first moves along `lift`, then swings to `away`. */
  lidLift: Vec3;
  lidAway: { at: Vec3; turn: Vec3 };
  build(): ConsoleParts;
}
