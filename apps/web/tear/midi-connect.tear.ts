import { choice, expect, host, knownBug, test, type Choice } from "@anomaly/tear/mbt";

import { MidiInput } from "@/features/midi/midi-input";

type Act = { op: "connect" | "press" | "dispose" };
type Input = { name: string; state: string; onmidimessage: null | ((event: object) => void) };
type App = { midi: MidiInput; inputs: Input[]; events: number };

const page = host<App, Act, number, unknown>({
  open() {
    const inputs: Input[] = [];
    // Every request gets its own access with its own inputs, and each of them hears every key.
    Object.defineProperty(navigator, "requestMIDIAccess", {
      configurable: true,
      value: async () => {
        const input: Input = { name: "Keys", state: "connected", onmidimessage: null };
        inputs.push(input);
        return { inputs: new Map([["1", input]]), onstatechange: null };
      },
    });
    const app: App = {
      inputs,
      events: 0,
      midi: new MidiInput({ onEvent: () => (app.events += 1), onChange: () => {} }),
    };
    return app;
  },
  async act(app, { op }) {
    if (op === "connect") {
      await app.midi.connect();
    } else if (op === "dispose") {
      app.midi.dispose();
    } else {
      app.events = 0;
      app.inputs.forEach((input) => input.onmidimessage?.({ data: Uint8Array.of(0x90, 60, 100), timeStamp: 0 }));
    }

    return app.events;
  },
  observe: (app) => app.inputs.length,
});

/** One key press is one note, and none after the page is gone. */
export default test<Act, { on: boolean; gone: boolean }, { page: typeof page }>({
  id: "midi-connect",
  maxSteps: 5,
  concurrency: 2,
  hosts: { page },
  state: () => ({ on: false, gone: false }),
  choices: (w): Choice<Act>[] => [
    ...(w.state.gone ? [] : [choice<Act>({ op: "connect" }, 2), choice<Act>({ op: "dispose" })]),
    choice<Act>({ op: "press" }),
  ],
  act(w, action) {
    w.state.on ||= action.op === "connect";
    w.state.gone ||= action.op === "dispose";
    w.hosts.page.send(action);
  },
  check(w) {
    const listening = w.apps.page.inputs.filter((input) => input.onmidimessage !== null).length;

    if (w.state.gone && listening > 0) {
      knownBug("listens-after-leaving");
    }

    if (listening > 1) {
      knownBug("every-key-twice");
    }

    expect(listening, "one-listener").toEqual(w.state.on && !w.state.gone ? 1 : 0);
  },
});
