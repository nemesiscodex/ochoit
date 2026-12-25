import { assert, choice, host, knownBug, test, type Choice } from "@anomaly/tear/mbt";
import { createSong, UNITS_PER_STEP } from "@ochoit/engine";

import { Studio } from "@/features/studio/studio";

import { ChipEngine } from "./chip-engine";

type Act = { op: "press" | "release"; pitch: number } | { op: "wait"; units: number } | { op: "listen" };
type App = { studio: Studio; chip: ChipEngine };
type Reply = { played: number; written: number } | null;

const recorder = host<App, Act, Reply, unknown>({
  async open() {
    const chip = new ChipEngine();
    const studio = new Studio({ ...createSong("nes"), steps: 8 }, async () => chip.asStudioEngine());
    await studio.play();
    await studio.toggleRecord();
    return { chip, studio };
  },
  act({ studio, chip }, action) {
    const key = "pitch" in action ? `key-${action.pitch}` : "";

    switch (action.op) {
      case "press":
        studio.pressKey(key, "pulse1", action.pitch, null, 0);
        // No finger is off a key again within one video frame.
        chip.advance(studio.getState().song, 4);
        return null;
      case "release":
        studio.releaseKey(key, 0);
        return null;
      case "wait":
        chip.advance(studio.getState().song, action.units);
        return null;
      case "listen": {
        // A note just played by hand is skipped once, so step over it before counting a whole loop.
        const { song } = studio.getState();
        chip.advance(song, 1.5 * UNITS_PER_STEP);
        chip.hits = [];
        chip.advanceLoop(song);
        return { played: chip.hits.length, written: song.voices.pulse1!.notes.length };
      }
    }
  },
  observe: ({ studio, chip }) => ({ at: chip.player!.elapsed, notes: studio.getState().song.voices.pulse1!.notes }),
});

/** What the player heard is what gets written, and what is written plays on every pass. */
export default test<Act, Record<string, never>, { recorder: typeof recorder }>({
  id: "recording",
  maxSteps: 12,
  hosts: { recorder },
  state: () => ({}),
  choices(w): Choice<Act>[] {
    const { held } = w.apps.recorder.studio.getState();
    return [
      ...[60, 64].map((pitch) => choice<Act>({ op: held.includes(pitch) ? "release" : "press", pitch }, 3)),
      choice<Act>({ op: "wait", units: 3 }, 2),
      choice<Act>({ op: "wait", units: 14 }, 2),
      choice<Act>({ op: "wait", units: 24 }),
      ...(held.length === 0 ? [choice<Act>({ op: "listen" })] : []),
    ];
  },
  act(w, action) {
    w.hosts.recorder.send(action);
  },
  reply(_, { action }, reply) {
    if (action.op === "listen") {
      const { played, written } = reply as NonNullable<Reply>;

      if (played < written) {
        knownBug("written-note-not-played");
      }

      assert(played === written, "played-too-often", `${written} notes written, ${played} played in one loop`);
    }
  },
  check(w) {
    const { studio, chip } = w.apps.recorder;

    if (studio.getState().song.voices.pulse1!.notes.length > chip.heard) {
      knownBug("unheard-note-written");
    }
  },
});
