import { createSong, UNITS_PER_STEP, type MachineId, type Note } from "@ochoit/engine";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createFakeEngine } from "./fake-engine";
import { Studio } from "./studio";

type Listener = (event: { data: Uint8Array; timeStamp: number }) => void;

function plugInKeyboard() {
  const input: { name: string; state: string; onmidimessage: Listener | null } = {
    name: "Test Keys",
    state: "connected",
    onmidimessage: null,
  };
  const access = { inputs: new Map([["1", input]]), onstatechange: null as (() => void) | null };
  Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: async () => access });
  return {
    send: (...data: number[]) => input.onmidimessage?.({ data: Uint8Array.from(data), timeStamp: 0 }),
    unplug: () => {
      input.state = "disconnected";
      access.onstatechange?.();
    },
  };
}

async function openStudio(machineId: MachineId = "nes") {
  const { fake, engine } = createFakeEngine();
  const studio = new Studio(createSong(machineId), async () => engine);
  await studio.startAudio();
  return { studio, fake };
}

const shape = (notes: readonly Note[]) =>
  notes.map((note) => [note.at / UNITS_PER_STEP, note.length / UNITS_PER_STEP, note.pitch]);
const notesOf = (studio: Studio, voiceId = "pulse1") => studio.getState().song.voices[voiceId]!.notes;
const addAt = (studio: Studio, step: number, pitch: number) =>
  studio.addNote({ at: step * UNITS_PER_STEP, length: UNITS_PER_STEP, pitch, params: studio.getState().sounds.pulse1! });

afterEach(() => {
  Reflect.deleteProperty(navigator, "requestMIDIAccess");
});

describe("recording from a MIDI keyboard", () => {
  it("counts in, records over the loop, and undoes the whole take at once", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    await studio.toggleRecord();

    expect(fake.play).toHaveBeenCalledWith({ countInBeats: 4 });

    fake.step = 0;
    keyboard.send(0x90, 60, 127);
    fake.step = 2;
    keyboard.send(0x80, 60, 0);
    fake.step = 4;
    keyboard.send(0x90, 64, 1);
    fake.step = 5;
    keyboard.send(0x90, 64, 0);

    expect(shape(notesOf(studio))).toEqual([
      [0, 2, 60],
      [4, 1, 64],
    ]);
    expect(notesOf(studio).map((note) => note.params.volume)).toEqual([15, 1]);

    studio.undo();
    expect(notesOf(studio)).toEqual([]);
  });

  it("layers a second voice while the loop runs, each take undone on its own", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    await studio.toggleRecord();
    keyboard.send(0x90, 60, 100);
    fake.step = 1;
    keyboard.send(0x80, 60, 0);
    await studio.toggleRecord();
    expect(studio.getState().transport).toBe("playing");

    studio.selectVoice("triangle");
    await studio.toggleRecord();
    fake.step = 33;
    keyboard.send(0x90, 45, 100);
    fake.step = 35;
    keyboard.send(0x80, 45, 0);

    expect(fake.play).toHaveBeenCalledTimes(1);
    expect(shape(notesOf(studio, "triangle"))).toEqual([[1, 2, 45]]);

    studio.undo();
    expect(notesOf(studio, "triangle")).toEqual([]);
    expect(notesOf(studio)).toHaveLength(1);
  });

  it("keeps a note still held when recording stops", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    await studio.toggleRecord();
    keyboard.send(0x90, 60, 100);
    fake.step = 3;
    studio.stop();

    expect(shape(notesOf(studio))).toEqual([[0, 3, 60]]);
  });

  it("does not carry a held key into the next take when the keyboard's own Start button is pressed", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    await studio.toggleRecord();
    keyboard.send(0x90, 60, 100);
    fake.step = 1;
    keyboard.send(0xfa);
    await vi.waitFor(() => expect(fake.play).toHaveBeenCalledTimes(2));
    keyboard.send(0x80, 60, 0);
    fake.step = 5;
    await studio.toggleRecord();
    fake.step = 8;
    studio.stop();

    expect(shape(notesOf(studio))).toEqual([[0, 1, 60]]);
  });

  it("tells the chip not to repeat a note it recorded ahead of time", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    await studio.toggleRecord();
    fake.step = 3.7;
    keyboard.send(0x90, 60, 100);
    fake.step = 3.8;
    keyboard.send(0x80, 60, 0);

    expect(shape(notesOf(studio))).toEqual([[4, 1, 60]]);
    expect(fake.skipPerformed).toHaveBeenCalledWith(0, 4 * UNITS_PER_STEP);
  });

  it("goes on recording after an undo in the middle of a take", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    await studio.toggleRecord();
    keyboard.send(0x90, 60, 100);
    fake.step = 2;
    studio.undo();
    keyboard.send(0x80, 60, 0);
    fake.step = 4;
    keyboard.send(0x90, 64, 100);
    fake.step = 5;
    keyboard.send(0x80, 64, 0);

    expect(studio.getState().transport).toBe("recording");
    expect(shape(notesOf(studio))).toEqual([[4, 1, 64]]);
  });
});

describe("a MIDI keyboard", () => {
  it("lets go of the bend when you switch voice", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    keyboard.send(0xe0, 127, 127);
    expect(fake.bend.mock.lastCall).toEqual([0, expect.closeTo(2, 1)]);

    studio.selectVoice("pulse2");
    expect(fake.bend.mock.lastCall).toEqual([0, 0]);
  });

  it("plays the selected voice, and channel 10 always plays the drums", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    studio.selectVoice("triangle");
    keyboard.send(0x90, 45, 100);
    keyboard.send(0x99, 38, 100);

    expect(fake.noteOn.mock.calls.map(([voice, pitch]) => [voice, pitch])).toEqual([
      [2, 45],
      [3, 2],
    ]);
  });

  it("can play one voice per channel", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio("gameboy");
    await studio.connectMidi();
    studio.setMidiRouting("channels");
    keyboard.send(0x92, 48, 100);

    expect(fake.noteOn).toHaveBeenCalledWith(2, 48, expect.anything());
  });

  it("stays silent for keys the chip cannot reach", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    keyboard.send(0x90, 20, 100);

    expect(fake.noteOn).not.toHaveBeenCalled();
  });

  it("ends the note it started, even after switching voice", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    keyboard.send(0x90, 60, 100);
    studio.selectVoice("pulse2");
    keyboard.send(0x80, 60, 0);

    expect(fake.noteOff).toHaveBeenCalledWith(0, 60);
  });

  it("holds notes with the pedal until it comes up", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    keyboard.send(0xb0, 64, 127);
    keyboard.send(0x90, 60, 100);
    keyboard.send(0x80, 60, 0);
    expect(fake.noteOff).not.toHaveBeenCalled();

    keyboard.send(0xb0, 64, 0);
    expect(fake.noteOff).toHaveBeenCalledWith(0, 60);
  });

  it("does not leave a note hanging when it is unplugged", async () => {
    const keyboard = plugInKeyboard();
    const { studio, fake } = await openStudio();
    await studio.connectMidi();
    keyboard.send(0x90, 60, 100);
    keyboard.unplug();

    expect(fake.noteOff).toHaveBeenCalledWith(0, 60);
    expect(studio.getState().midi).toEqual({ status: "on", devices: [] });
  });

  it("says so when the browser has no MIDI or blocks it", async () => {
    const { studio } = await openStudio();
    await studio.connectMidi();
    expect(studio.getState().midi.status).toBe("unsupported");

    Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: () => Promise.reject(new Error()) });
    await studio.connectMidi();
    expect(studio.getState().midi.status).toBe("blocked");
  });
});

describe("editing notes", () => {
  it("brings back notes a drag only passed over", async () => {
    const { studio } = await openStudio();
    addAt(studio, 0, 60);
    addAt(studio, 2, 64);
    studio.select([0]);
    const { song, selection } = studio.getState();
    studio.moveSelected(2 * UNITS_PER_STEP, 0, song, selection, "drag");
    expect(shape(notesOf(studio))).toEqual([[2, 1, 60]]);

    studio.moveSelected(3 * UNITS_PER_STEP, 1, song, selection, "drag");
    expect(shape(notesOf(studio))).toEqual([
      [2, 1, 64],
      [3, 1, 61],
    ]);

    studio.undo();
    expect(shape(notesOf(studio))).toEqual([
      [0, 1, 60],
      [2, 1, 64],
    ]);
  });

  it("stops a move at the edges of the loop and of the chip's range", async () => {
    const { studio } = await openStudio();
    addAt(studio, 1, 34);
    studio.moveSelected(-5 * UNITS_PER_STEP, -5);

    expect(shape(notesOf(studio))).toEqual([[0, 1, 33]]);
  });

  it("changes the selected notes and the next ones, but not the others", async () => {
    const { studio } = await openStudio();
    addAt(studio, 0, 60);
    addAt(studio, 2, 60);
    studio.setSound("duty", 0);

    expect(notesOf(studio).map((note) => note.params.duty)).toEqual([2, 0]);
    expect(studio.getState().sounds.pulse1!.duty).toBe(0);
  });

  it("repeats a phrase right after itself", async () => {
    const { studio } = await openStudio();
    addAt(studio, 0, 60);
    addAt(studio, 1, 62);
    studio.selectAll();
    studio.repeatSelected();

    expect(shape(notesOf(studio)).map(([at]) => at)).toEqual([0, 1, 2, 3]);
    expect(studio.getState().selection).toEqual([2 * UNITS_PER_STEP, 3 * UNITS_PER_STEP]);
  });

  it("undoes opening another song", async () => {
    const { studio } = await openStudio();
    addAt(studio, 0, 60);
    studio.clear();
    expect(notesOf(studio)).toEqual([]);

    studio.undo();
    expect(notesOf(studio)).toHaveLength(1);
  });

  it("sends every change to the chip", async () => {
    const { studio, fake } = await openStudio();
    addAt(studio, 0, 60);
    expect(fake.song).toBe(studio.getState().song);

    studio.toggleTrack("noise", "muted");
    expect(fake.song?.voices.noise!.muted).toBe(true);
  });
});

describe("undo and the sound bank", () => {
  it("never flips mute or solo", async () => {
    const { studio } = await openStudio();
    addAt(studio, 0, 60);
    studio.toggleTrack("noise", "muted");
    studio.undo();
    expect(studio.getState().song.voices.noise!.muted).toBe(true);

    studio.toggleTrack("noise", "muted");
    studio.redo();
    expect(studio.getState().song.voices.noise!.muted).toBe(false);
  });

  it("keeps every note on its own clip when an earlier clip is deleted", async () => {
    const { studio } = await openStudio();
    const clip = (name: string) => ({ name, rate: 15, bytes: new Uint8Array(17) });
    studio.setBanks({ samples: [clip("a"), clip("b"), clip("c")] });
    studio.selectVoice("sample");
    [0, 1, 2].forEach((sample) =>
      studio.addNote({ at: sample * UNITS_PER_STEP, length: UNITS_PER_STEP, pitch: 15, params: { sample } }),
    );
    studio.select([UNITS_PER_STEP]);
    studio.setSound("sample", 1);
    studio.removeSample(0);
    const { banks } = studio.getState().song;

    expect(notesOf(studio, "sample").map((note) => banks.samples[note.params.sample!]!.name)).toEqual(["b", "c"]);
    expect(studio.getState().sounds.sample!.sample).toBe(0);
  });
});

describe("a browser that holds the sound back", () => {
  it("does not pretend to play, and plays on the next press that is allowed", async () => {
    const { fake, engine } = createFakeEngine();
    fake.isRunning = false;
    const studio = new Studio(createSong("nes"), async () => engine);
    await studio.play();
    expect(studio.getState()).toMatchObject({ audio: "off", transport: "stopped" });

    fake.isRunning = true;
    await studio.play();
    expect(fake.play).toHaveBeenCalledTimes(1);
    expect(studio.getState().transport).toBe("playing");
  });

  it("sounds the very first key once the chip is ready", async () => {
    const { fake, engine } = createFakeEngine();
    const studio = new Studio(createSong("nes"), async () => engine);
    studio.pressKey("KeyA", "pulse1", 60, null, 0);

    await vi.waitFor(() => expect(fake.noteOn).toHaveBeenCalledWith(0, 60, expect.anything()));
  });

  it("closes a sound engine that arrives after the page is gone", async () => {
    const { fake, engine } = createFakeEngine();
    const studio = new Studio(createSong("nes"), async () => engine);
    const started = studio.startAudio();
    studio.dispose();
    await started;

    expect(fake.dispose).toHaveBeenCalled();
  });
});

it("reports when the browser cannot start sound, and tries again on the next press", async () => {
  const create = vi.fn().mockRejectedValueOnce(new Error("no audio")).mockResolvedValueOnce(createFakeEngine().engine);
  const studio = new Studio(createSong("nes"), create);
  await studio.play();
  expect(studio.getState()).toMatchObject({ audio: "failed", transport: "stopped" });

  await studio.play();
  expect(studio.getState()).toMatchObject({ audio: "on", transport: "playing" });
});
