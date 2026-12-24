import {
  createSong,
  doubleSong,
  getInitialParams,
  getMachine,
  getPitchForMidiNote,
  getPitchRange,
  getSnapUnits,
  getSongUnits,
  getTrack,
  layNotes,
  resizeSong,
  setTrack,
  TakeRecorder,
  UNITS_PER_STEP,
  type Banks,
  type MachineId,
  type MachineSpec,
  type Note,
  type Params,
  type SnapId,
  type Song,
  type TakenNote,
  type VoiceSpec,
} from "@ochoit/engine";
import type { StudioEngine } from "@ochoit/engine/web";

import { MidiInput, type MidiState } from "@/features/midi/midi-input";
import type { MidiEvent } from "@/features/midi/midi-message";

export type TransportState = "stopped" | "playing" | "recording";
export type AudioState = "off" | "starting" | "on" | "failed";
export type MidiRouting = "selected" | "channels";

export type StudioState = {
  song: Song;
  canUndo: boolean;
  canRedo: boolean;
  voiceId: string;
  /** Start positions of the selected notes on the selected voice. One voice never has two notes at one position. */
  selection: readonly number[];
  /** The sound each voice's next note gets. */
  sounds: Readonly<Record<string, Params>>;
  /** Pitches sounding now on the selected voice because someone holds a key. */
  held: readonly number[];
  octave: number;
  snap: SnapId;
  transport: TransportState;
  metronome: boolean;
  volume: number;
  audio: AudioState;
  midi: MidiState;
  midiRouting: MidiRouting;
};

type EditOptions = {
  /** Edits in a row with the same key undo as one, such as one drag or one recorded take. */
  group?: string;
  selection?: readonly number[];
};

type SoundingKey = { voiceId: string; pitch: number };

const historyLimit = 200;
const maxSoundingKeys = 64;
const drumChannel = 10;

/**
 * One open song on one machine: its edit history, the transport, and every way of playing notes. Components read
 * `getState()` and call methods. Nothing here knows which machine it is.
 */
export class Studio {
  readonly machineId: MachineId;
  readonly spec: MachineSpec;
  private state: StudioState;
  private past: Song[] = [];
  private future: Song[] = [];
  private group: string | null = null;
  private engine: StudioEngine | null = null;
  private starting: Promise<StudioEngine | null> | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly midi: MidiInput;
  private readonly take = new TakeRecorder();
  private takeCount = 0;
  /** What each physical key started, so its release ends the same note even if the voice was switched meanwhile. */
  private readonly sounding = new Map<string, SoundingKey>();
  private readonly sustained = new Set<string>();
  private readonly sustain = new Set<number>();

  constructor(
    song: Song,
    private readonly createEngine: () => Promise<StudioEngine>,
  ) {
    const { spec } = getMachine(song.machine);
    this.machineId = song.machine;
    this.spec = spec;
    this.state = {
      song,
      canUndo: false,
      canRedo: false,
      voiceId: spec.voices[0]!.id,
      selection: [],
      sounds: Object.fromEntries(spec.voices.map((voice) => [voice.id, getSoundFromSong(song, voice)])),
      held: [],
      octave: 4,
      snap: "step",
      transport: "stopped",
      metronome: true,
      volume: 0.8,
      audio: "off",
      midi: { status: "off", devices: [] },
      midiRouting: "selected",
    };
    this.midi = new MidiInput({
      onEvent: (event, pageTime) => this.handleMidi(event, pageTime),
      onChange: (midi) => this.update({ midi }),
    });
  }

  getState = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get report() {
    return this.engine?.report ?? null;
  }

  /** Where the loop is now, by ear. Null while stopped and below zero while counting in. */
  getPlayhead(): number | null {
    if (this.state.transport === "stopped" || this.engine === null || this.engine.report?.playing !== true) {
      return null;
    }

    const position = this.engine.getHeardPosition(performance.now());
    return position === null || position < 0 ? position : position % getSongUnits(this.state.song);
  }

  dispose() {
    this.midi.dispose();
    this.engine?.dispose();
    this.engine = null;
    this.listeners.clear();
  }

  // Audio

  /** Browsers only start sound inside a click, tap or key press. */
  async startAudio(): Promise<StudioEngine | null> {
    if (this.engine !== null) {
      await this.engine.resume();
      return this.engine;
    }

    this.starting ??= this.openAudio();
    return this.starting;
  }

  private async openAudio() {
    this.update({ audio: "starting" });

    try {
      const engine = await this.createEngine();
      engine.setVolume(this.state.volume);
      engine.setSong(this.state.song);
      engine.setMetronome(this.state.metronome);
      this.engine = engine;
      this.update({ audio: "on" });
      return engine;
    } catch {
      this.starting = null;
      this.update({ audio: "failed" });
      return null;
    }
  }

  setVolume(volume: number) {
    this.engine?.setVolume(volume);
    this.update({ volume });
  }

  // Transport

  async play() {
    const engine = await this.startAudio();

    if (engine !== null) {
      engine.play();
      this.update({ transport: "playing" });
    }
  }

  stop() {
    this.finishTake();
    this.engine?.stop();
    this.update({ transport: "stopped" });
  }

  async togglePlay() {
    if (this.state.transport === "stopped") {
      await this.play();
    } else {
      this.stop();
    }
  }

  /** From a stop this counts in one bar. While playing it drops in and out without stopping the loop. */
  async toggleRecord() {
    if (this.state.transport === "recording") {
      this.finishTake();
      this.update({ transport: "playing" });
      return;
    }

    const wasStopped = this.state.transport === "stopped";
    const engine = await this.startAudio();

    if (engine === null) {
      return;
    }

    if (wasStopped) {
      engine.play({ countInBeats: 4 });
    }

    this.takeCount += 1;
    this.update({ transport: "recording", selection: [] });
  }

  setMetronome(metronome: boolean) {
    this.engine?.setMetronome(metronome);
    this.update({ metronome });
  }

  private finishTake() {
    if (this.state.transport === "recording") {
      this.commitTake(this.take.releaseAll(this.getTakePosition(performance.now()), this.getTakeOptions()));
    }
  }

  private getTakeOptions() {
    return { songUnits: getSongUnits(this.state.song), snapUnits: getSnapUnits(this.state.snap) };
  }

  private getTakePosition(pageTime: number) {
    return this.engine?.getHeardPosition(pageTime) ?? 0;
  }

  private commitTake(taken: readonly (TakenNote | null)[]) {
    const notes = taken.filter((note) => note !== null);

    if (notes.length === 0) {
      return;
    }

    this.edit(
      (song) =>
        notes.reduce((current, { voiceId, note }) => addNotes(current, voiceId, [note]), song),
      { group: `take-${this.takeCount}` },
    );
  }

  // Playing notes

  /** `key` names the physical key, so the same one can be released later. */
  pressKey(key: string, voiceId: string, pitch: number, velocity: number | null, pageTime: number) {
    if (this.sounding.has(key)) {
      this.releaseKey(key, pageTime);
    }

    // A keyboard that never sends note-off must not grow this forever.
    if (this.sounding.size >= maxSoundingKeys) {
      this.releaseAll();
    }

    const voice = this.getVoice(voiceId);
    const params = withVelocity(voice, this.state.sounds[voiceId]!, velocity);
    this.sounding.set(key, { voiceId, pitch });
    this.updateHeld();

    if (this.engine === null) {
      return;
    }

    this.engine.noteOn(this.spec.voices.indexOf(voice), pitch, params);

    if (this.state.transport === "recording") {
      this.commitTake([
        this.take.press(voiceId, pitch, params, this.getTakePosition(pageTime), this.getTakeOptions()),
      ]);
    }
  }

  releaseKey(key: string, pageTime: number) {
    const sound = this.sounding.get(key);

    if (sound === undefined) {
      return;
    }

    this.sounding.delete(key);
    this.sustained.delete(key);
    this.updateHeld();
    this.engine?.noteOff(this.spec.voices.indexOf(this.getVoice(sound.voiceId)), sound.pitch);

    if (this.state.transport === "recording") {
      this.commitTake([
        this.take.release(sound.voiceId, sound.pitch, this.getTakePosition(pageTime), this.getTakeOptions()),
      ]);
    }
  }

  releaseAll() {
    [...this.sounding.keys()].forEach((key) => this.releaseKey(key, performance.now()));
    this.engine?.releaseAll();
  }

  /** Plays one note briefly, for feedback while editing. Quiet during playback, where it would only get in the way. */
  preview(voiceId: string, pitch: number, params: Params) {
    if (this.engine === null || this.state.transport !== "stopped") {
      return;
    }

    const { engine } = this;
    const voice = this.spec.voices.findIndex((candidate) => candidate.id === voiceId);
    engine.noteOn(voice, pitch, params);
    setTimeout(() => engine.noteOff(voice, pitch), 140);
  }

  private updateHeld() {
    const held = [...this.sounding.values()]
      .filter((sound) => sound.voiceId === this.state.voiceId)
      .map((sound) => sound.pitch);
    this.update({ held });
  }

  // MIDI

  async connectMidi() {
    await Promise.all([this.midi.connect(), this.startAudio()]);
  }

  reconnectMidi() {
    return this.midi.reconnect();
  }

  setMidiRouting(midiRouting: MidiRouting) {
    this.releaseAll();
    this.update({ midiRouting });
  }

  private handleMidi(event: MidiEvent, pageTime: number) {
    switch (event.type) {
      case "noteOn": {
        const voice = this.getMidiVoice(event.channel);
        const pitch = voice === undefined ? null : getPitchForMidiNote(voice, event.note);

        if (voice !== undefined && pitch !== null) {
          this.pressKey(getMidiKey(event.channel, event.note), voice.id, pitch, event.velocity, pageTime);
        }

        return;
      }
      case "noteOff": {
        const key = getMidiKey(event.channel, event.note);

        if (this.sustain.has(event.channel)) {
          this.sustained.add(key);
        } else {
          this.releaseKey(key, pageTime);
        }

        return;
      }
      case "sustain":
        if (event.on) {
          this.sustain.add(event.channel);
        } else {
          this.sustain.delete(event.channel);
          this.releaseChannel(event.channel, pageTime, this.sustained);
        }

        return;
      case "allOff":
        this.sustain.delete(event.channel);
        this.releaseChannel(event.channel, pageTime, this.sounding.keys());
        return;
      case "bend": {
        const voice = this.getMidiVoice(event.channel);

        if (voice !== undefined) {
          this.engine?.bend(this.spec.voices.indexOf(voice), event.semitones);
        }

        return;
      }
      case "start":
        void this.play();
        return;
      case "stop":
        this.stop();
    }
  }

  private releaseChannel(channel: number, pageTime: number, keys: Iterable<string>) {
    [...keys]
      .filter((key) => key.startsWith(getMidiKey(channel, "")))
      .forEach((key) => this.releaseKey(key, pageTime));
  }

  /** Drum pads send on channel 10, so they always reach the drum voice. */
  private getMidiVoice(channel: number): VoiceSpec | undefined {
    if (channel === drumChannel) {
      return this.spec.voices.find((voice) => voice.keys.kind === "rows");
    }

    return this.state.midiRouting === "channels" ? this.spec.voices[channel - 1] : this.getVoice(this.state.voiceId);
  }

  // Editing

  edit(change: (song: Song) => Song, { group, selection }: EditOptions = {}) {
    const song = change(this.state.song);

    if (song === this.state.song) {
      return;
    }

    if (group === undefined || group !== this.group) {
      this.past = [...this.past, this.state.song].slice(-historyLimit);
    }

    this.group = group ?? null;
    this.future = [];
    this.showSong(song, selection ?? this.state.selection);
  }

  /** Ends a run of grouped edits, so the next one undoes on its own. */
  endGroup() {
    this.group = null;
  }

  undo() {
    const song = this.past.at(-1);

    if (song !== undefined) {
      this.past = this.past.slice(0, -1);
      this.future = [this.state.song, ...this.future];
      this.group = null;
      this.showSong(song, []);
    }
  }

  redo() {
    const [song, ...rest] = this.future;

    if (song !== undefined) {
      this.future = rest;
      this.past = [...this.past, this.state.song];
      this.group = null;
      this.showSong(song, []);
    }
  }

  private showSong(song: Song, selection: readonly number[]) {
    this.engine?.setSong(song);
    const positions = new Set(getTrack(song, this.state.voiceId).notes.map((note) => note.at));
    this.update({
      song,
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
      selection: selection.filter((at) => positions.has(at)),
    });
  }

  /** Replaces the whole song. It can be undone. */
  openSong(song: Song) {
    this.stop();
    this.edit(() => song, { selection: [] });
    this.update({
      sounds: Object.fromEntries(this.spec.voices.map((voice) => [voice.id, getSoundFromSong(song, voice)])),
    });
  }

  clear() {
    this.openSong(createSong(this.machineId));
  }

  selectVoice(voiceId: string) {
    if (voiceId !== this.state.voiceId) {
      this.update({ voiceId, selection: [] });
      this.updateHeld();
    }
  }

  select(selection: readonly number[]) {
    this.update({ selection });
  }

  selectAll() {
    this.select(getTrack(this.state.song, this.state.voiceId).notes.map((note) => note.at));
  }

  addNote(note: Note, options: EditOptions = {}) {
    const { voiceId } = this.state;
    this.edit((song) => addNotes(song, voiceId, [note]), { selection: [note.at], ...options });
  }

  deleteSelected() {
    this.edit((song) => this.mapNotes(song, (note, selected) => (selected ? null : note)), { selection: [] });
  }

  /**
   * Moves the selection as one block and stops at the edges of the loop and the chip's range. `base` is the song the
   * drag started from, so notes passed over on the way come back.
   */
  moveSelected(units: number, pitches: number, base = this.state.song, baseSelection = this.state.selection, group?: string) {
    const { voiceId } = this.state;
    const { notes } = getTrack(base, voiceId);
    const picked = new Set(baseSelection);
    const moving = notes.filter((note) => picked.has(note.at));

    if (moving.length === 0) {
      return;
    }

    const { low, high } = getPitchRange(this.getVoice(voiceId));
    const last = moving.at(-1)!;
    const shift = clamp(units, -moving[0]!.at, getSongUnits(base) - last.at - last.length);
    const rise = clamp(
      pitches,
      low - Math.min(...moving.map((note) => note.pitch)),
      high - Math.max(...moving.map((note) => note.pitch)),
    );
    const moved = moving.map((note) => ({ ...note, at: note.at + shift, pitch: note.pitch + rise }));
    const still = notes.filter((note) => !picked.has(note.at));

    this.edit((song) => setTrack(song, voiceId, { notes: layNotes(still, moved, getSongUnits(base)) }), {
      group,
      selection: moved.map((note) => note.at),
    });
  }

  resizeSelected(units: number, base = this.state.song, group?: string) {
    const { voiceId, selection } = this.state;
    const { notes } = getTrack(base, voiceId);
    const picked = new Set(selection);
    const snap = getSnapUnits(this.state.snap);
    const resized = notes
      .filter((note) => picked.has(note.at))
      .map((note) => ({ ...note, length: Math.max(snap, note.length + units) }));
    const still = notes.filter((note) => !picked.has(note.at));

    this.edit((song) => setTrack(song, voiceId, { notes: layNotes(still, resized, getSongUnits(base)) }), { group });
  }

  /** Copies the selection right after itself. */
  repeatSelected() {
    const { song, voiceId, selection } = this.state;
    const picked = new Set(selection);
    const notes = getTrack(song, voiceId).notes.filter((note) => picked.has(note.at));

    if (notes.length === 0) {
      return;
    }

    const last = notes.at(-1)!;
    const width = Math.ceil((last.at + last.length - notes[0]!.at) / UNITS_PER_STEP) * UNITS_PER_STEP;
    const copies = notes
      .map((note) => ({ ...note, at: note.at + width }))
      .filter((note) => note.at < getSongUnits(song));

    if (copies.length > 0) {
      this.edit((current) => addNotes(current, voiceId, copies), { selection: copies.map((note) => note.at) });
    }
  }

  /** Changes the selected notes, and the sound of the next ones. */
  setSound(controlId: string, value: number) {
    const { voiceId, sounds, selection } = this.state;
    this.update({ sounds: { ...sounds, [voiceId]: { ...sounds[voiceId]!, [controlId]: value } } });

    if (selection.length > 0) {
      this.edit(
        (song) =>
          this.mapNotes(song, (note, selected) =>
            selected ? { ...note, params: { ...note.params, [controlId]: value } } : note,
          ),
        { group: `sound-${voiceId}-${controlId}-${selection.join()}` },
      );
    }
  }

  setSong(changes: Partial<Pick<Song, "title" | "author" | "bpm" | "speaker">>, group?: string) {
    this.edit((song) => ({ ...song, ...changes }), { group });
  }

  setSteps(steps: number) {
    this.finishRecordingFirst();
    this.edit((song) => (song.steps === steps ? song : resizeSong(song, steps)));
  }

  doubleLoop() {
    this.finishRecordingFirst();
    this.edit(doubleSong);
  }

  /** Muting is a listening aid, so it stays out of the undo history. */
  toggleTrack(voiceId: string, flag: "muted" | "solo") {
    const song = setTrack(this.state.song, voiceId, { [flag]: !getTrack(this.state.song, voiceId)[flag] });
    this.engine?.setSong(song);
    this.update({ song });
  }

  setBanks(banks: Partial<Banks>, group?: string) {
    this.edit((song) => ({ ...song, banks: { ...song.banks, ...banks } }), { group });
  }

  setSnap(snap: SnapId) {
    this.update({ snap });
  }

  setOctave(octave: number) {
    this.update({ octave: clamp(octave, 1, 7) });
  }

  getVoice(voiceId: string): VoiceSpec {
    const voice = this.spec.voices.find((candidate) => candidate.id === voiceId);

    if (voice === undefined) {
      throw new Error(`The ${this.spec.name} has no voice called "${voiceId}".`);
    }

    return voice;
  }

  // A take measures time in loops of a fixed length.
  private finishRecordingFirst() {
    if (this.state.transport === "recording") {
      this.finishTake();
      this.update({ transport: "playing" });
    }
  }

  private mapNotes(song: Song, change: (note: Note, selected: boolean) => Note | null) {
    const { voiceId, selection } = this.state;
    const picked = new Set(selection);
    const notes = getTrack(song, voiceId).notes.flatMap((note) => change(note, picked.has(note.at)) ?? []);
    return setTrack(song, voiceId, { notes });
  }

  private update(changes: Partial<StudioState>) {
    this.state = { ...this.state, ...changes };
    this.listeners.forEach((listener) => listener());
  }
}

function addNotes(song: Song, voiceId: string, notes: readonly Note[]) {
  return setTrack(song, voiceId, { notes: layNotes(getTrack(song, voiceId).notes, notes, getSongUnits(song)) });
}

/** A song opens with the sound its own first note has, so adding to it matches. */
function getSoundFromSong(song: Song, voice: VoiceSpec): Params {
  return getTrack(song, voice.id).notes[0]?.params ?? getInitialParams(voice);
}

function withVelocity(voice: VoiceSpec, params: Params, velocity: number | null): Params {
  const control = voice.controls.find((candidate) => candidate.id === voice.velocityControl);

  if (velocity === null || control?.kind !== "level") {
    return params;
  }

  return { ...params, [control.id]: Math.round(control.min + (velocity / 127) * (control.max - control.min)) };
}

function getMidiKey(channel: number, note: number | "") {
  return `midi-${channel}-${note}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
