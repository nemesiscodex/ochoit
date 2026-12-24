import type { Params } from "../machine";
import type { PlayOptions } from "../player";
import { getUnitsPerSecond, type Song } from "../song";
import { PROCESSOR_NAME, type StudioCommand, type StudioReport } from "./protocol";

/** The page's handle on the machine running in the audio thread. */
export class StudioEngine {
  private song: Song | null = null;
  private latest: StudioReport | null = null;
  private readonly listeners = new Set<(report: StudioReport) => void>();

  private constructor(
    private readonly context: AudioContext,
    private readonly node: AudioWorkletNode,
    private readonly output: GainNode,
  ) {
    node.port.onmessage = ({ data }: MessageEvent<StudioReport>) => {
      this.latest = data;
      this.listeners.forEach((listener) => listener(data));
    };
  }

  /** Must run inside a click, tap or key press, or the browser keeps the sound off. */
  static async create(workletUrl: string): Promise<StudioEngine> {
    const context = new AudioContext({ latencyHint: "interactive" });
    const resumed = context.resume();
    await context.audioWorklet.addModule(workletUrl);
    const node = new AudioWorkletNode(context, PROCESSOR_NAME, { numberOfInputs: 0, outputChannelCount: [2] });
    const output = context.createGain();
    node.connect(output).connect(context.destination);
    await resumed;
    return new StudioEngine(context, node, output);
  }

  get report() {
    return this.latest;
  }

  async resume() {
    if (this.context.state !== "running") {
      await this.context.resume();
    }
  }

  dispose() {
    this.listeners.clear();
    void this.context.close();
  }

  subscribe(listener: (report: StudioReport) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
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
