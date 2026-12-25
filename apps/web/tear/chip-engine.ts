import { getSongUnits, getUnitsPerSecond, Player, type MachineCore, type Song } from "@ochoit/engine";
import type { StudioEngine } from "@ochoit/engine/web";

const sampleRate = 8000;

type Hit = { voice: number; pitch: number };

/**
 * The real player and chip in the test's own process, in place of the audio thread. Commands run at once and the song
 * only moves when a test calls `advance`, so a test hears exactly what the chip was told to do.
 */
export class ChipEngine {
  player: Player | null = null;
  /** The pitch each voice sounds now. A voice that was let go has no entry. */
  readonly sounding = new Map<number, number>();
  /** Every note started, by hand or by the song. */
  hits: Hit[] = [];
  /** How many notes lasted at least one video frame. Anything shorter was never heard. */
  heard = 0;
  private readonly fresh = new Set<number>();
  isRunning = true;
  report: { playing: boolean } | null = null;
  onRunningChange: ((isRunning: boolean) => void) | null = null;
  private waiting: (() => void)[] = [];

  /** The browser lets the sound start. */
  unlock() {
    this.isRunning = true;
    this.waiting.splice(0).forEach((resolve) => resolve());
  }

  async resume() {
    if (!this.isRunning) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }

    return this.isRunning;
  }

  setSong(song: Song) {
    if (this.player === null) {
      this.player = new Player(song, sampleRate);
      this.listen(this.player.core);
    } else {
      this.player.setSong(song);
    }
  }

  /** Plays on for this much of the song. */
  advance(song: Song, units: number) {
    const length = Math.round((units / getUnitsPerSecond(song)) * sampleRate);
    const block = new Float32Array(length);
    const scopes = this.player!.spec.voices.map(() => new Float32Array(length));
    this.player!.render(block, new Float32Array(length), scopes);
  }

  advanceLoop(song: Song) {
    this.advance(song, getSongUnits(song));
  }

  asStudioEngine() {
    return this as unknown as StudioEngine;
  }

  play(options = {}) {
    this.player!.play(options);
    this.report = { playing: true };
  }

  stop() {
    this.player!.stop();
    this.report = { playing: false };
  }

  noteOn(voice: number, pitch: number, params: Record<string, number>) {
    this.player!.noteOn(voice, pitch, params);
  }

  noteOff(voice: number, pitch: number) {
    this.player!.noteOff(voice, pitch);
  }

  releaseAll() {
    this.player!.releaseAll();
  }

  skipPerformed(voice: number, at: number) {
    this.player!.skipPerformed(voice, at);
  }

  bend(voice: number, semitones: number) {
    this.player!.bend(voice, semitones);
  }

  setMetronome(on: boolean) {
    this.player!.setMetronome(on);
  }

  getHeardPosition() {
    return this.player!.elapsed;
  }

  setVolume() {}

  dispose() {}

  private listen(core: MachineCore) {
    const noteOn = core.noteOn.bind(core);
    const noteOff = core.noteOff.bind(core);
    const tick = core.tick.bind(core);
    core.noteOn = (voice, pitch, params) => {
      this.sounding.set(voice, pitch);
      this.hits.push({ voice, pitch });
      this.fresh.add(voice);
      noteOn(voice, pitch, params);
    };
    core.noteOff = (voice) => {
      this.sounding.delete(voice);
      this.fresh.delete(voice);
      noteOff(voice);
    };
    core.tick = () => {
      this.heard += this.fresh.size;
      this.fresh.clear();
      tick();
    };
  }
}
