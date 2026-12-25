import { choice, host, knownBug, test, type Choice } from "@anomaly/tear/mbt";
import { createSong } from "@ochoit/engine";

import { Studio } from "@/features/studio/studio";

import { ChipEngine } from "./chip-engine";

type Act =
  | { op: "midi"; data: number[] }
  | { op: "keyDown" | "keyUp" }
  | { op: "preview"; pitch: number }
  | { op: "blur" }
  | { op: "wait"; ms: number };

type App = { studio: Studio; chip: ChipEngine; send: (data: number[]) => void };
/** MIDI keys the fingers are on, and which of those were pressed since the window last lost focus. */
type State = { down: number[]; fingers: number[]; last: Act["op"] | null };

const keys = host<App, Act, null, unknown>({
  clock: "virtual",
  async open() {
    const input = { name: "Keys", state: "connected", onmidimessage: null as null | ((event: object) => void) };
    Object.defineProperty(navigator, "requestMIDIAccess", {
      configurable: true,
      value: async () => ({ inputs: new Map([["1", input]]), onstatechange: null }),
    });
    const chip = new ChipEngine();
    const studio = new Studio(createSong("nes"), async () => chip.asStudioEngine());
    await studio.connectMidi();
    return { studio, chip, send: (data) => input.onmidimessage?.({ data: Uint8Array.from(data), timeStamp: 0 }) };
  },
  async act({ studio, send }, action, ctx) {
    switch (action.op) {
      case "midi":
        send(action.data);
        break;
      case "keyDown":
        studio.pressKey("KeyA", "pulse1", 60, null, 0);
        break;
      case "keyUp":
        studio.releaseKey("KeyA", 0);
        break;
      case "preview":
        studio.preview("pulse1", action.pitch, studio.getState().sounds.pulse1!);
        break;
      case "blur":
        studio.releaseAll();
        break;
      case "wait":
        await ctx.clock!.advanceMs(action.ms);
    }

    return null;
  },
  observe: ({ studio, chip }) => ({ held: studio.getState().held, sounding: [...chip.sounding] }),
});

const noteOn = (note: number): Act => ({ op: "midi", data: [0x90, note, 100] });
const noteOff = (note: number): Act => ({ op: "midi", data: [0x80, note, 0] });
const pedal = (value: number): Act => ({ op: "midi", data: [0xb0, 64, value] });

/** Holding a key must sound, whatever else is played, clicked or held by the pedal. */
export default test<Act, State, { keys: typeof keys }>({
  id: "held-keys-sound",
  maxSteps: 10,
  hosts: { keys },
  state: () => ({ down: [], fingers: [], last: null }),
  choices(w): Choice<Act>[] {
    return [
      ...[60, 64].map((note) => choice(w.state.down.includes(note) ? noteOff(note) : noteOn(note), 3)),
      choice(pedal(127)),
      choice(pedal(0)),
      choice<Act>({ op: "keyDown" }),
      choice<Act>({ op: "keyUp" }),
      choice<Act>({ op: "preview", pitch: 60 }),
      choice<Act>({ op: "blur" }),
      choice<Act>({ op: "wait", ms: 200 }),
    ];
  },
  act(w, action) {
    w.state.last = action.op;

    if (action.op === "blur") {
      w.state.fingers = [];
    } else if (action.op === "midi" && action.data[0] !== 0xb0) {
      const [status, note] = action.data;
      w.state.fingers = w.state.fingers.filter((finger) => finger !== note);
      w.state.down = w.state.down.filter((finger) => finger !== note);

      if (status === 0x90) {
        w.state.fingers.push(note!);
        w.state.down.push(note!);
      }
    }

    w.hosts.keys.send(action);
  },
  check(w) {
    const { studio, chip } = w.apps.keys;
    const { held } = studio.getState();

    if (held.length > 0 && !chip.sounding.has(0)) {
      knownBug(w.state.last === "wait" ? "preview-cuts-held-key" : "same-pitch-key-cuts-held-key");
    }

    if (w.state.fingers.some((finger) => !held.includes(finger))) {
      knownBug("pedal-cuts-held-key");
    }
  },
});
