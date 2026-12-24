import { parseSongText, type MachineId, type Song } from "@ochoit/engine";

import { songExamples } from "./nes-examples";
import { gameBoyStarter, nesStarter } from "./starter-songs";

export type Example = { id: string; title: string; author: string; about: string; load: () => Song };

/** What the app shows for a machine beyond its sound. A new machine needs an entry here, or the build fails. */
export type MachinePresentation = {
  /** A still from the first frame of its intro. */
  image: string;
  /** Plays when you open the machine for the first time, and leads the examples. */
  starter: Song;
  examples: readonly Example[];
};

export const presentations: Record<MachineId, MachinePresentation> = {
  nes: {
    image: "/machines/nes.webp",
    starter: nesStarter,
    examples: [
      {
        id: "starter",
        title: nesStarter.title,
        author: nesStarter.author,
        about: "Chords from one voice, a triangle that doubles as the kick drum, and noise for the rest.",
        load: () => nesStarter,
      },
      ...songExamples.map((example) => ({
        id: example.id,
        title: example.name,
        author: example.author,
        about: example.summary,
        load: () => parseSongText(example.dsl),
      })),
    ],
  },
  gameboy: {
    image: "/machines/gameboy.webp",
    starter: gameBoyStarter,
    examples: [
      {
        id: "starter",
        title: gameBoyStarter.title,
        author: gameBoyStarter.author,
        about: "Melody in the middle, harmony on the right, and the wave voice bouncing octaves underneath.",
        load: () => gameBoyStarter,
      },
    ],
  },
};
