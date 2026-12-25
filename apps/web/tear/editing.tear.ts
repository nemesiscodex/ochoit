import { assert, choice, expect, host, knownBug, test, type Choice } from "@anomaly/tear/mbt";
import { createSong, getSongUnits, parseSongText, serializeSong, UNITS_PER_STEP, type SnapId } from "@ochoit/engine";

import { Studio } from "@/features/studio/studio";

type Act =
  | { op: "add"; at: number; length: number }
  | { op: "pick"; index: number }
  | { op: "voice"; id: "pulse1" | "sample" }
  | { op: "resize" | "move"; units: number }
  | { op: "snap"; id: SnapId }
  | { op: "steps"; steps: number }
  | { op: "addClip" }
  | { op: "removeClip"; slot: number }
  | { op: "selectAll" | "delete" | "repeat" | "double" | "undo" | "redo" | "clear" | "volume" };

type Reply = { before: string; after: string; lengths: [number, number] };

const lengthsOf = (studio: Studio) => {
  const { song, voiceId } = studio.getState();
  return song.voices[voiceId]!.notes.reduce((sum, note) => sum + note.length, 0);
};

const editor = host<Studio, Act, Reply, unknown>({
  open: () => new Studio({ ...createSong("nes"), steps: 8 }, () => Promise.reject(new Error("no sound here"))),
  act(studio, action) {
    const before = serializeSong(studio.getState().song);
    const length = lengthsOf(studio);
    run(studio, action);
    return { before, after: serializeSong(studio.getState().song), lengths: [length, lengthsOf(studio)] };
  },
  observe: (studio) => {
    const { song, selection, canUndo, canRedo } = studio.getState();
    return { song: serializeSong(song), selection, canUndo, canRedo };
  },
});

function run(studio: Studio, action: Act) {
  const { song, voiceId, sounds } = studio.getState();

  switch (action.op) {
    case "add":
      return studio.addNote({ at: action.at, length: action.length, pitch: 5 + 55 * Number(voiceId === "pulse1"), params: sounds[voiceId]! });
    case "pick":
      return studio.select(song.voices[voiceId]!.notes.slice(action.index, action.index + 1).map((note) => note.at));
    case "voice":
      return studio.selectVoice(action.id);
    case "resize":
      return studio.resizeSelected(action.units);
    case "move":
      return studio.moveSelected(action.units, 0);
    case "snap":
      return studio.setSnap(action.id);
    case "steps":
      return studio.setSteps(action.steps);
    case "addClip": {
      const { samples } = song.banks;
      studio.setBanks({ samples: [...samples, { name: `clip ${samples.length}`, rate: 5, bytes: new Uint8Array(17) }] });
      return studio.setNextSound("sample", "sample", samples.length);
    }
    case "removeClip":
      return studio.removeSample(action.slot);
    case "selectAll":
      return studio.selectAll();
    case "delete":
      return studio.deleteSelected();
    case "repeat":
      return studio.repeatSelected();
    case "double":
      return studio.doubleLoop();
    case "undo":
      return studio.undo();
    case "redo":
      return studio.redo();
    case "clear":
      return studio.clear();
    case "volume":
      return studio.setSound("volume", 3);
  }
}

export default test<Act, Record<string, never>, { editor: typeof editor }>({
  id: "editing",
  maxSteps: 12,
  hosts: { editor },
  state: () => ({}),
  choices(w): Choice<Act>[] {
    const { song } = w.apps.editor.getState();
    return [
      ...[0, 8, 24, 48, 180].map((at, index) => choice<Act>({ op: "add", at, length: [24, 8, 24, 30, 24][index]! })),
      choice<Act>({ op: "pick", index: 0 }),
      choice<Act>({ op: "pick", index: 1 }),
      ...["pulse1" as const, "sample" as const].map((id) => choice<Act>({ op: "voice", id })),
      ...[-UNITS_PER_STEP, UNITS_PER_STEP].flatMap((units) => [
        choice<Act>({ op: "resize", units }),
        choice<Act>({ op: "move", units }),
      ]),
      choice<Act>({ op: "steps", steps: 4 }),
      ...(song.banks.samples.length < 4 ? [choice<Act>({ op: "addClip" })] : []),
      ...song.banks.samples.map((_, slot) => choice<Act>({ op: "removeClip", slot })),
      ...(["selectAll", "delete", "repeat", "double", "undo", "redo", "clear"] as const).map((op) => choice<Act>({ op })),
    ];
  },
  act(w, action) {
    const { canUndo, canRedo } = w.apps.editor.getState();
    // The buttons for these are greyed out when there is nothing to do.
    if ((action.op !== "undo" || canUndo) && (action.op !== "redo" || canRedo)) {
      w.hosts.editor.send(action);
    }
  },
  reply(_, { action }, reply) {
    const result = reply as Reply;

    if ((action.op === "undo" || action.op === "redo") && result.before === result.after) {
      knownBug("undo-does-nothing");
    }

    if (action.op === "resize" && action.units < 0 && result.lengths[1] > result.lengths[0]) {
      knownBug("shrinking-lengthens");
    }
  },
  check(w) {
    const { song, sounds } = w.apps.editor.getState();
    expect(serializeSong(parseSongText(serializeSong(song))), "save-round-trip").toEqual(serializeSong(song));

    for (const { notes } of Object.values(song.voices)) {
      notes.forEach((note, index) => {
        const end = notes[index + 1]?.at ?? getSongUnits(song);
        assert(note.at >= 0 && note.length > 0 && note.at + note.length <= end, "notes-overlap", JSON.stringify(notes));
      });
    }

    const { samples } = song.banks;

    if (samples.length > 0 && sounds.sample!.sample! >= samples.length) {
      knownBug("next-note-has-no-clip");
    }
  },
});
