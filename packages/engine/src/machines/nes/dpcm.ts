import type { SampleSlot } from "../../machine";
import { dmcPeriods, NES_CLOCK_HZ } from "./apu";

/** The longest sample the length register can describe. */
export const DPCM_MAX_BYTES = 4081;
export const DPCM_START_LEVEL = 64;

export const dpcmRates: readonly number[] = dmcPeriods.map((period) => NES_CLOCK_HZ / period);

/** The highest rate whose sample still fits, so short sounds stay crisp and long ones lose detail as they did then. */
export function getBestDpcmRate(durationSeconds: number) {
  for (let rate = dpcmRates.length - 1; rate > 0; rate -= 1) {
    if (durationSeconds * dpcmRates[rate]! <= DPCM_MAX_BYTES * 8) {
      return rate;
    }
  }

  return 0;
}

/** Converts audio (-1 to 1) to the 1-bit up/down stream the 2A03 plays. */
export function encodeDpcm(
  name: string,
  pcm: ArrayLike<number>,
  inputRate: number,
  rate = getBestDpcmRate(pcm.length / inputRate),
): SampleSlot {
  const step = inputRate / dpcmRates[rate]!;
  const bitCount = Math.min(Math.floor(pcm.length / step), DPCM_MAX_BYTES * 8);
  // The length register counts in blocks of 16 bytes plus one.
  const byteCount = Math.min(DPCM_MAX_BYTES, Math.ceil(Math.max(0, Math.ceil(bitCount / 8) - 1) / 16) * 16 + 1);
  const bytes = new Uint8Array(byteCount);
  const peak = getPeak(pcm);
  const gain = peak > 0 ? 56 / peak : 0;
  let level = DPCM_START_LEVEL;

  for (let bit = 0; bit < byteCount * 8; bit += 1) {
    const target = DPCM_START_LEVEL + (bit < bitCount ? averageAt(pcm, bit * step, step) * gain : 0);
    const up = level === target ? bit % 2 === 0 : level < target;

    level = Math.min(126, Math.max(0, level + (up ? 2 : -2)));

    if (up) {
      bytes[bit >> 3] = bytes[bit >> 3]! | (1 << (bit & 7));
    }
  }

  return { name, rate, bytes };
}

export function decodeDpcm(bytes: Uint8Array): Float32Array {
  const pcm = new Float32Array(bytes.length * 8);
  let level = DPCM_START_LEVEL;

  for (let bit = 0; bit < pcm.length; bit += 1) {
    level = Math.min(126, Math.max(0, level + (((bytes[bit >> 3]! >> (bit & 7)) & 1) === 1 ? 2 : -2)));
    pcm[bit] = (level - DPCM_START_LEVEL) / DPCM_START_LEVEL;
  }

  return pcm;
}

function getPeak(pcm: ArrayLike<number>) {
  let peak = 0;

  for (let index = 0; index < pcm.length; index += 1) {
    peak = Math.max(peak, Math.abs(pcm[index]!));
  }

  return peak;
}

function averageAt(pcm: ArrayLike<number>, position: number, width: number) {
  const start = Math.floor(position);
  const end = Math.min(pcm.length, Math.max(start + 1, Math.floor(position + width)));
  let sum = 0;

  for (let index = start; index < end; index += 1) {
    sum += pcm[index]!;
  }

  return end > start ? sum / (end - start) : 0;
}
