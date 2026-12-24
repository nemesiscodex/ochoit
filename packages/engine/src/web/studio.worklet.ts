import { Player } from "../player";
import { PROCESSOR_NAME, SCOPE_LENGTH, type StudioCommand, type StudioReport } from "./protocol";

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new () => AudioWorkletProcessor & { process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean },
): void;

const reportsPerSecond = 60;

class StudioProcessor extends AudioWorkletProcessor {
  private player: Player | null = null;
  private blockScopes: Float32Array[] = [];
  private scopes: Float32Array[] = [];
  private samplesToReport = 0;

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<StudioCommand>) => this.run(data);
  }

  private run(command: StudioCommand) {
    if (command.type === "song") {
      if (this.player === null || this.player.spec.id !== command.song.machine) {
        this.player = new Player(command.song, sampleRate);
        this.scopes = this.player.spec.voices.map(() => new Float32Array(SCOPE_LENGTH));
        this.blockScopes = [];
      } else {
        this.player.setSong(command.song);
      }

      return;
    }

    const player = this.player;

    if (player === null) {
      return;
    }

    switch (command.type) {
      case "play":
        return player.play(command);
      case "stop":
        return player.stop();
      case "noteOn":
        return player.noteOn(command.voice, command.pitch, command.params);
      case "noteOff":
        return player.noteOff(command.voice, command.pitch);
      case "releaseAll":
        return player.releaseAll();
      case "skipPerformed":
        return player.skipPerformed(command.voice, command.at);
      case "bend":
        return player.bend(command.voice, command.semitones);
      case "metronome":
        return player.setMetronome(command.on);
    }
  }

  process(_inputs: Float32Array[][], [output]: Float32Array[][]) {
    const left = output?.[0];
    const player = this.player;

    if (left === undefined || player === null) {
      return true;
    }

    const { elapsed } = player;

    if (this.blockScopes[0]?.length !== left.length) {
      this.blockScopes = player.spec.voices.map(() => new Float32Array(left.length));
    }

    player.render(left, output![1] ?? left, this.blockScopes);
    this.scopes.forEach((scope, voice) => {
      scope.copyWithin(0, left.length);
      scope.set(this.blockScopes[voice]!, SCOPE_LENGTH - left.length);
    });

    this.samplesToReport -= left.length;

    if (this.samplesToReport <= 0) {
      this.samplesToReport += sampleRate / reportsPerSecond;
      this.port.postMessage({
        time: currentTime,
        elapsed,
        playing: player.playing,
        registers: player.core.registers,
        scopes: this.scopes,
      } satisfies StudioReport);
    }

    return true;
  }
}

registerProcessor(PROCESSOR_NAME, StudioProcessor);
