import { CanvasTexture, SRGBColorSpace } from "three";

export type Draw = (context: CanvasRenderingContext2D, width: number, height: number) => void;

export const SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';

export function canvasTexture(width: number, height: number, draw: Draw): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");

  if (context === null) {
    throw new Error("This browser cannot draw on a 2D canvas.");
  }

  draw(context, width, height);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;

  return texture;
}

const GLYPHS: Record<string, readonly string[]> = {
  O: [".###.", "##.##", "##.##", "##.##", ".###."],
  C: [".####", "##...", "##...", "##...", ".####"],
  H: ["##.##", "##.##", "#####", "##.##", "##.##"],
  I: ["##", "##", "##", "##", "##"],
  T: ["######", "..##..", "..##..", "..##..", "..##.."],
};

const WORDMARK = [..."OCHOIT"].map((letter) => GLYPHS[letter]);
const WORDMARK_CELLS = WORDMARK.reduce((width, glyph) => width + glyph[0].length + 1, -1);

export const WORDMARK_ASPECT = WORDMARK_CELLS / 5;

/** Draws "OCHOIT" in square pixels, `height` tall with its top left corner at x, y. Needs no web font. */
export function drawWordmark(context: CanvasRenderingContext2D, x: number, y: number, height: number): void {
  const cell = height / 5;
  let column = 0;

  for (const glyph of WORDMARK) {
    glyph.forEach((row, line) => {
      [...row].forEach((bit, index) => {
        if (bit === "#") {
          // The overlap hides the hairline gaps antialiasing leaves between cells.
          context.fillRect(x + (column + index) * cell, y + line * cell, cell * 1.04, cell * 1.04);
        }
      });
    });
    column += glyph[0].length + 1;
  }
}

/** A repeatable 0..1 noise source, so every run of the film draws the same grain. */
export function createNoise(seed: number): () => number {
  let state = seed;

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lays fine grain over the whole canvas, `strength` 0..1. */
export function drawGrain(context: CanvasRenderingContext2D, width: number, height: number, strength: number): void {
  const size = 128;
  const tile = document.createElement("canvas");
  tile.width = size;
  tile.height = size;
  const tileContext = tile.getContext("2d");
  const pixels = tileContext?.createImageData(size, size);

  if (tileContext === null || pixels === undefined) {
    return;
  }

  const noise = createNoise(7);

  for (let index = 0; index < pixels.data.length; index += 4) {
    const value = noise();
    pixels.data.fill(value > 0.5 ? 255 : 0, index, index + 3);
    pixels.data[index + 3] = Math.abs(value - 0.5) * 2 * 255 * strength;
  }

  tileContext.putImageData(pixels, 0, 0);
  const pattern = context.createPattern(tile, "repeat");

  if (pattern !== null) {
    context.fillStyle = pattern;
    context.fillRect(0, 0, width, height);
  }
}
