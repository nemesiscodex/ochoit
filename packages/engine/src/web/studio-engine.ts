import type { Params } from "../machine";
import type { PlayOptions } from "../player";
import { getUnitsPerSecond, type Song } from "../song";
import { PROCESSOR_NAME, type StudioCommand, type StudioReport } from "./protocol";

const unlockEvents = ["pointerdown", "pointerup", "click", "keydown"] as const;
const resumeWaitMs = 1500;

/** Must resume inside the event itself: Safari refuses one that comes even a promise later. */
function resumeOnPress(context: AudioContext) {
  const resume = () => {
    if (context.state !== "running") {
      void context.resume();
    }
  };
  unlockEvents.forEach((type) => window.addEventListener(type, resume, { capture: true }));
  return () => unlockEvents.forEach((type) => window.removeEventListener(type, resume, { capture: true }));
}

/** The page's handle on the machine running in the audio thread. */
export class StudioEngine {
  private song: Song | null = null;
  private latest: StudioReport | null = null;

  private constructor(
    private readonly context: AudioContext,
    private readonly node: AudioWorkletNode,
    private readonly output: GainNode,
    private readonly stopUnlocking: () => void,
  ) {
    node.port.onmessage = ({ data }: MessageEvent<StudioReport>) => {
      this.latest = data;
    };
    context.onstatechange = () => this.onRunningChange?.(this.isRunning);
  }

  onRunningChange: ((isRunning: boolean) => void) | null = null;

  get isRunning() {
    return this.context.state === "running";
  }

  /**
   * The browser may hold the sound back until the visitor clicks, taps or presses a key, and it may take it away again
   * later, for a phone call for example. `isRunning` says which, and any later press turns it back on.
   */
  static async create(workletUrl: string): Promise<StudioEngine> {
    const context = new AudioContext({ latencyHint: "interactive" });
    const stopUnlocking = resumeOnPress(context);
    await context.audioWorklet.addModule(workletUrl);
    const node = new AudioWorkletNode(context, PROCESSOR_NAME, { numberOfInputs: 0, outputChannelCount: [2] });
    const output = context.createGain();
    node.connect(output).connect(context.destination);
    return new StudioEngine(context, node, output, stopUnlocking);
  }

  get report() {
    return this.latest;
  }

  /** False when the browser still holds the sound back. Its own promise would then never settle. */
  async resume(): Promise<boolean> {
    if (!this.isRunning) {
      await Promise.race([this.context.resume(), new Promise((resolve) => setTimeout(resolve, resumeWaitMs))]);
    }

    return this.isRunning;
  }

  dispose() {
    this.onRunningChange = null;
    this.context.onstatechange = null;
    this.stopUnlocking();
    void this.context.close();
  }

  setVolume(volume: number) {
    this.output.gain.setTargetAtTime(volume, this.context.currentTime, 0.01);
  }

  setSong(song: Song) {
    this.song = song;
    this.send({ type: "song", song });
  }

  play(options: PlayOptions = {}) {
    this.send({ type: "play", ...options });
  }

  stop() {
    this.send({ type: "stop" });
  }

  noteOn(voice: number, pitch: number, params: Params) {
    this.send({ type: "noteOn", voice, pitch, params });
  }

  noteOff(voice: number, pitch: number) {
    this.send({ type: "noteOff", voice, pitch });
  }

  releaseAll() {
    this.send({ type: "releaseAll" });
  }

  skipPerformed(voice: number, at: number) {
    this.send({ type: "skipPerformed", voice, at });
  }

  bend(voice: number, semitones: number) {
    this.send({ type: "bend", voice, semitones });
  }

  setMetronome(on: boolean) {
    this.send({ type: "metronome", on });
  }

  /**
   * The song position coming out of the speakers at a moment on the page clock (`event.timeStamp`). Recording uses
   * this, because people play along to what they hear and sound leaves the speakers later than it was made.
   */
  getHeardPosition(pageTime: number): number | null {
    if (this.latest === null || this.song === null) {
      return null;
    }

    const heardTime = this.getHeardTime(pageTime);
    return this.latest.elapsed + (heardTime - this.latest.time) * getUnitsPerSecond(this.song);
  }

  private getHeardTime(pageTime: number) {
    const { contextTime, performanceTime } = this.context.getOutputTimestamp();

    if (contextTime !== undefined && performanceTime !== undefined && performanceTime > 0) {
      return contextTime + (pageTime - performanceTime) / 1000;
    }

    return (
      this.context.currentTime - (this.context.outputLatency || this.context.baseLatency) + (pageTime - performance.now()) / 1000
    );
  }

  private send(command: StudioCommand) {
    this.node.port.postMessage(command);
  }
}
