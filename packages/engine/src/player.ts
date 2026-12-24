import { OnePoleHighpass, OnePoleLowpass, runFilters, type Filter } from "./dsp/filters";
import type { MachineCore, MachineSpec, Params } from "./machine";
import { getMachine } from "./machines";
import { getMutedMask, getSongUnits, getTrack, getUnitsPerSecond, type Note, type Song } from "./song";

type VoiceState = {
  /** Keys held by the player, oldest first. The newest one sounds. */
  held: { pitch: number; params: Params }[];
  /** The song note now sounding, and its end measured from the start of the current frame. */
  playing: { note: Note; unitsToEnd: number } | null;
};

export type PlayOptions = {
  from?: number;
  countInBeats?: number;
};

const clickSeconds = 0.03;

/**
 * Plays a song on a machine, the way a game's sound driver did: it wakes once per video frame, writes the chip's
 * registers and sleeps. Live playing and WAV export both run this same code.
 */
export class Player {
  readonly core: MachineCore;
  readonly spec: MachineSpec;
  private readonly voices: VoiceState[];
  private readonly samplesPerTick: number;
  private readonly speaker: readonly Filter[];
  private song: Song;
  private samplesToTick: number;
  private running = false;
  /** In song units. Negative while counting in. */
  private position = 0;
  private loops = 0;
  private metronome = false;
  private click: { samplesLeft: number; hz: number } = { samplesLeft: 0, hz: 0 };

  constructor(
    song: Song,
    private readonly sampleRate: number,
  ) {
    const machine = getMachine(song.machine);
    this.song = song;
    this.spec = machine.spec;
    this.core = machine.createCore(sampleRate);
    this.voices = this.spec.voices.map(() => ({ held: [], playing: null }));
    this.samplesPerTick = sampleRate / this.spec.tickHz;
    this.samplesToTick = this.samplesPerTick;
    this.speaker = this.createSpeaker();
    this.core.loadBanks(song.banks);
    this.core.setMuted(getMutedMask(song));
  }

  get playing() {
    return this.running;
  }

  /** Song units played since the first beat, growing across loops. Exact to the sample, though notes move per frame. */
  get elapsed() {
    const ahead = this.running ? (this.samplesToTick / this.samplesPerTick) * this.unitsPerTick : 0;
    return this.loops * getSongUnits(this.song) + this.position - ahead;
  }

  private get unitsPerTick() {
    return getUnitsPerSecond(this.song) / this.spec.tickHz;
  }

  setSong(song: Song) {
    if (song.banks !== this.song.banks) {
      this.core.loadBanks(song.banks);
    }

    this.song = song;
    this.core.setMuted(getMutedMask(song));

    if (this.position >= getSongUnits(song)) {
      this.position %= getSongUnits(song);
    }

    this.voices.forEach((voice, index) => {
      const note = voice.playing?.note;

      if (note !== undefined && !this.getNotes(index).some((other) => other.at === note.at && other.pitch === note.pitch)) {
        this.endNote(index);
      }
    });
  }

  setMetronome(on: boolean) {
    this.metronome = on;
  }

  play({ from = 0, countInBeats = 0 }: PlayOptions = {}) {
    const beatUnits = getSongUnits({ steps: this.song.stepsPerBeat });
    this.voices.forEach((_, index) => this.endNote(index));
    this.position = countInBeats > 0 ? -countInBeats * beatUnits : from % getSongUnits(this.song);
    this.loops = 0;
    this.running = true;
    // Start on the next sample rather than up to a frame later.
    this.samplesToTick = 0;
  }

  stop() {
    this.running = false;
    this.voices.forEach((_, index) => this.endNote(index));
  }

  noteOn(voice: number, pitch: number, params: Params) {
    const state = this.voices[voice]!;
    state.held = [...state.held.filter((key) => key.pitch !== pitch), { pitch, params }];
    state.playing = null;
    this.core.noteOn(voice, pitch, params);
  }

  noteOff(voice: number, pitch: number) {
    const state = this.voices[voice]!;
    const wasSounding = state.held.at(-1)?.pitch === pitch;
    state.held = state.held.filter((key) => key.pitch !== pitch);

    if (!wasSounding) {
      return;
    }

    const next = state.held.at(-1);

    if (next === undefined) {
      this.core.noteOff(voice);
    } else {
      this.core.noteOn(voice, next.pitch, next.params);
    }
  }

  releaseAll() {
    this.voices.forEach((voice, index) => {
      if (voice.held.length > 0) {
        voice.held = [];
        this.core.noteOff(index);
      }
    });
  }

  bend(voice: number, semitones: number) {
    this.core.bend(voice, semitones);
  }

  render(left: Float32Array, right: Float32Array, scopes: readonly Float32Array[]) {
    let index = 0;

    while (index < left.length) {
      if (this.samplesToTick < 1) {
        this.tick();
        this.samplesToTick += this.samplesPerTick;
      }

      const end = Math.min(left.length, index + Math.max(1, Math.floor(this.samplesToTick)));
      this.core.render(left, right, scopes, index, end);
      this.samplesToTick -= end - index;
      index = end;
    }

    this.finish(left, right);
  }

  private tick() {
    this.core.tick();

    if (!this.running) {
      return;
    }

    const songUnits = getSongUnits(this.song);
    const step = this.unitsPerTick;
    const from = this.position;
    const to = from + step;

    this.voices.forEach((voice, index) => {
      // Let go one frame before the next note could start, or two equal notes in a row would sound like one.
      if (voice.playing !== null && (voice.playing.unitsToEnd -= step) < 2 * step) {
        this.endNote(index);
      }
    });

    this.startNotes(from, Math.min(to, songUnits), 0);

    if (to >= songUnits) {
      this.startNotes(0, to - songUnits, songUnits - from);
    }

    this.startClick(from, to);
    this.position = to;

    if (to >= songUnits) {
      this.position -= songUnits;
      this.loops += 1;
    }
  }

  /** `wait` is how far into the current frame `from` is. */
  private startNotes(from: number, to: number, wait: number) {
    this.voices.forEach((voice, index) => {
      if (voice.held.length > 0) {
        return;
      }

      for (const note of this.getNotes(index)) {
        if (note.at >= from && note.at < to) {
          voice.playing = { note, unitsToEnd: wait + note.at - from + note.length };
          this.core.noteOn(index, note.pitch, note.params);
        }
      }
    });
  }

  private endNote(index: number) {
    const voice = this.voices[index]!;

    if (voice.playing !== null) {
      voice.playing = null;
      this.core.noteOff(index);
    }
  }

  private getNotes(voice: number) {
    return getTrack(this.song, this.spec.voices[voice]!.id).notes;
  }

  private startClick(from: number, to: number) {
    if (!this.metronome && from >= 0) {
      return;
    }

    const beatUnits = getSongUnits({ steps: this.song.stepsPerBeat });
    const beat = Math.ceil(from / beatUnits);

    if (beat * beatUnits >= from && beat * beatUnits < to) {
      this.click = { samplesLeft: Math.round(clickSeconds * this.sampleRate), hz: beat % 4 === 0 ? 1760 : 1175 };
    }
  }

  private createSpeaker(): readonly Filter[] {
    const { highpassHz, lowpassHz } = this.spec.speaker;
    return [
      new OnePoleHighpass(highpassHz, this.sampleRate),
      new OnePoleHighpass(highpassHz, this.sampleRate),
      new OnePoleLowpass(lowpassHz, this.sampleRate),
      new OnePoleLowpass(lowpassHz, this.sampleRate),
    ];
  }

  private finish(left: Float32Array, right: Float32Array) {
    const total = Math.round(clickSeconds * this.sampleRate);

    for (let index = 0; index < left.length; index += 1) {
      if (this.song.speaker) {
        // One small speaker, so both sides come out of the middle.
        const sound = runFilters(this.speaker, (left[index]! + right[index]!) / 2) * 1.4;
        left[index] = sound;
        right[index] = sound;
      }

      if (this.click.samplesLeft > 0) {
        const age = total - this.click.samplesLeft;
        const value =
          Math.sin((2 * Math.PI * this.click.hz * age) / this.sampleRate) * 0.25 * (this.click.samplesLeft / total);
        left[index] = left[index]! + value;
        right[index] = right[index]! + value;
        this.click.samplesLeft -= 1;
      }
    }
  }
}
