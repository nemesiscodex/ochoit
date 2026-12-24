import { parseMidiMessage, type MidiEvent } from "./midi-message";

export type MidiStatus = "off" | "asking" | "on" | "blocked" | "unsupported";

export type MidiState = {
  status: MidiStatus;
  /** Names of the inputs plugged in now. */
  devices: readonly string[];
};

type MidiHandlers = {
  onEvent: (event: MidiEvent, pageTime: number) => void;
  onChange: (state: MidiState) => void;
};

/** Listens to every MIDI input, including ones plugged in later. */
export class MidiInput {
  private access: MIDIAccess | null = null;
  private devices: readonly string[] = [];

  constructor(private readonly handlers: MidiHandlers) {}

  /** The browser asks for permission the first time, so call this from a click. */
  async connect() {
    if (this.access !== null) {
      return;
    }

    if (!("requestMIDIAccess" in navigator)) {
      this.handlers.onChange({ status: "unsupported", devices: [] });
      return;
    }

    this.handlers.onChange({ status: "asking", devices: [] });

    try {
      this.access = await navigator.requestMIDIAccess();
    } catch {
      this.handlers.onChange({ status: "blocked", devices: [] });
      return;
    }

    this.access.onstatechange = () => this.listen();
    this.listen();
  }

  /** Connects without asking, when the visitor allowed it on an earlier visit. */
  async reconnect() {
    try {
      const permission = await navigator.permissions.query({ name: "midi" as PermissionName });

      if (permission.state === "granted") {
        await this.connect();
      }
    } catch {
      // This browser cannot say whether MIDI was allowed, so wait for the button.
    }
  }

  dispose() {
    if (this.access !== null) {
      this.access.onstatechange = null;
      this.access.inputs.forEach((input) => {
        input.onmidimessage = null;
      });
      this.access = null;
    }
  }

  private listen() {
    if (this.access === null) {
      return;
    }

    const inputs = [...this.access.inputs.values()].filter((input) => input.state === "connected");

    for (const input of inputs) {
      input.onmidimessage = ({ data, timeStamp }) => {
        const event = data === null ? null : parseMidiMessage(data);

        if (event !== null) {
          this.handlers.onEvent(event, timeStamp);
        }
      };
    }

    const names = inputs.map((input) => input.name ?? "MIDI keyboard");

    // Unplugging a keyboard with keys down never sends their note-off.
    if (names.length < this.devices.length) {
      for (let channel = 1; channel <= 16; channel += 1) {
        this.handlers.onEvent({ type: "allOff", channel }, performance.now());
      }
    }

    this.devices = names;
    this.handlers.onChange({ status: "on", devices: names });
  }
}
