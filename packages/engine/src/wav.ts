import { Player } from "./player";
import { getSongSeconds, type Song } from "./song";

const blockSize = 4096;
const tailSeconds = 0.25;

export type RenderedSong = { left: Float32Array; right: Float32Array; sampleRate: number };

/** Renders with the same player and chip as live playback, so the file sounds like the editor. */
export function renderSong(song: Song, loops = 1, sampleRate = 48_000): RenderedSong {
  const player = new Player(song, sampleRate);
  const loopLength = Math.round(getSongSeconds(song) * loops * sampleRate);
  const length = loopLength + Math.round(tailSeconds * sampleRate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const scopes = player.spec.voices.map(() => new Float32Array(blockSize));
  let position = 0;
  player.play();

  while (position < length) {
    // End a block exactly where the last loop ends, so the next loop never starts.
    const limit = position < loopLength ? loopLength : length;
    const end = Math.min(limit, position + blockSize);

    if (position === loopLength) {
      player.stop();
    }

    player.render(left.subarray(position, end), right.subarray(position, end), scopes);
    position = end;
  }

  return { left, right, sampleRate };
}

export function encodeWav({ left, right, sampleRate }: RenderedSong): ArrayBuffer {
  const bytesPerFrame = 4;
  const dataBytes = left.length * bytesPerFrame;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) =>
    [...text].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));

  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeText(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerFrame, true);
  view.setUint16(32, bytesPerFrame, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataBytes, true);

  for (let index = 0; index < left.length; index += 1) {
    view.setInt16(44 + index * 4, toPcm16(left[index]!), true);
    view.setInt16(46 + index * 4, toPcm16(right[index]!), true);
  }

  return buffer;
}

function toPcm16(value: number) {
  return Math.round(Math.min(1, Math.max(-1, value)) * 32_767);
}
