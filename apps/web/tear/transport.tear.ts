import { choice, host, knownBug, test, type Choice } from "@anomaly/tear/mbt";
import { createSong } from "@ochoit/engine";

import { Studio } from "@/features/studio/studio";

import { ChipEngine } from "./chip-engine";

type Act = { op: "togglePlay" | "toggleRecord" | "stop" | "openSong" | "interrupt" | "unlock" };
type App = { studio: Studio; chip: ChipEngine };
/** Whether the last thing asked for was silence. */
type State = { wantsSilence: boolean };

const transport = host<App, Act, null, unknown>({
  open() {
    const chip = new ChipEngine();
    chip.isRunning = false;
    return { chip, studio: new Studio(createSong("nes"), async () => chip.asStudioEngine()) };
  },
  act({ studio, chip }, { op }) {
    switch (op) {
      case "togglePlay":
        void studio.togglePlay();
        break;
      case "toggleRecord":
        void studio.toggleRecord();
        break;
      case "stop":
        studio.stop();
        break;
      case "openSong":
        studio.openSong(createSong("nes"));
        break;
      // A phone call takes the sound away. The page also opens without it, until the chip has loaded.
      case "interrupt":
        chip.isRunning = false;
        break;
      case "unlock":
        chip.unlock();
    }

    return null;
  },
  observe: ({ studio, chip }) => ({ transport: studio.getState().transport, playing: chip.player?.playing ?? false }),
});

/** The buttons say what the chip does, and Stop means stop. */
export default test<Act, State, { transport: typeof transport }>({
  id: "transport",
  maxSteps: 10,
  hosts: { transport },
  state: () => ({ wantsSilence: true }),
  choices: (): Choice<Act>[] =>
    (["togglePlay", "toggleRecord", "stop", "openSong", "interrupt", "unlock"] as const).map((op) => choice<Act>({ op })),
  act(w, action) {
    if (action.op === "stop" || action.op === "openSong") {
      w.state.wantsSilence = true;
    } else if (action.op === "togglePlay" || action.op === "toggleRecord") {
      w.state.wantsSilence = false;
    }

    w.hosts.transport.send(action);
  },
  check(w) {
    const { studio, chip } = w.apps.transport;
    const state = studio.getState().transport;
    const playing = chip.player?.playing ?? false;

    if ((state !== "stopped") !== playing) {
      knownBug("button-lies");
    }

    if (w.state.wantsSilence && playing) {
      knownBug("plays-after-stop");
    }
  },
});
