import { type BufferGeometry, Group, Mesh, MeshStandardMaterial, RingGeometry, type Shape } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { block, extrude, flatShape, offsetPath, ribbon, rod, sheet, type Vec2 } from "./geometry";
import { PartBin } from "./part-bin";
import { canvasTexture, createNoise, drawGrain, drawWordmark, SANS, WORDMARK_ASPECT } from "./print";
import { Signal } from "./signal";

type Side = "top" | "right" | "bottom" | "left";

const SIDE_ANGLES: Record<Side, number> = { top: 0, right: -Math.PI / 2, bottom: Math.PI, left: Math.PI / 2 };

const THICKNESS = 0.035;
const CHIP_HEIGHT = 0.085;
const EPOXY = "#1b1b1e";
const TIN = "#cfccc4";
const TEXELS = 900;

export interface BoardColors {
  mask: string;
  copper: string;
  silk: string;
}

export interface ChipVoice {
  color: string;
  side: Side;
  /** Counted from the left, or from the top on the left and right sides. */
  pin: number;
  /** Where the trace goes after it leaves the pin. */
  path: readonly Vec2[];
}

interface ChipShape {
  at: Vec2;
  width: number;
  height: number;
  /** Pins on the top and bottom sides, and on the left and right sides when `quad` is given. */
  pins: number;
  quad?: number;
}

export interface SoundChipShape extends ChipShape {
  name: string;
  code: string;
  voices: readonly ChipVoice[];
}

/** The chip the film flies to. Its face looks along the board's +z. */
export interface SoundChip {
  at: Vec2;
  width: number;
  height: number;
  faceZ: number;
  signals: readonly Signal[];
}

interface PinPlace {
  side: Side;
  index: number;
  at: Vec2;
  angle: number;
}

/** Lays out a circuit board in the xy plane, parts on the +z side, with z = 0 at its surface. */
export class BoardBuilder {
  readonly bin = new PartBin();
  readonly #group = new Group();
  readonly #shadows: { at: Vec2; width: number; height: number; round: boolean }[] = [];
  readonly #labels: { text: string; at: Vec2; size: number }[] = [];
  readonly #outlines: { at: Vec2; width: number; height: number }[] = [];
  readonly #shape: Shape;
  readonly #width: number;
  readonly #height: number;
  readonly #colors: BoardColors;

  constructor(shape: Shape, width: number, height: number, colors: BoardColors) {
    this.#shape = shape;
    this.#width = width;
    this.#height = height;
    this.#colors = colors;
  }

  label(text: string, at: Vec2, size = 0.05): void {
    this.#labels.push({ text, at, size });
  }

  footprint(at: Vec2, width: number, height: number, round = false): void {
    this.#shadows.push({ at, width, height, round });
  }

  /** A bundle of parallel traces under the green mask. */
  bus(points: readonly Vec2[], count: number, pitch = 0.028): void {
    for (let index = 0; index < count; index += 1) {
      const path = offsetPath(points, (index - (count - 1) / 2) * pitch);
      this.bin.add("satin", this.#colors.copper, ribbon(path, 0.011), [0, 0, 0.0016]);
      this.via(path[0]);
      this.via(path[path.length - 1]);
    }
  }

  via([x, y]: Vec2): void {
    this.bin.add("metal", "#c79a55", new RingGeometry(0.0055, 0.013, 12), [x, y, 0.0024]);
  }

  chip(shape: ChipShape, name: string): void {
    this.#package(shape, () => false);
    const { at, width, height } = shape;
    const texture = canvasTexture(256, Math.round((256 * height) / width), (context, w, h) => {
      context.fillStyle = "#a9a8a2";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.font = `600 ${Math.min(h * 0.36, w * 0.16)}px ${SANS}`;
      context.fillText(name, w / 2, h / 2);
    });
    this.bin.print(texture, width, height, [...at, CHIP_HEIGHT + 0.001]);
  }

  soundChip(shape: SoundChipShape): SoundChip {
    const { at, width, height, voices } = shape;
    const isVoicePin = (place: PinPlace) => voices.some(({ side, pin }) => side === place.side && pin === place.index);
    const places = this.#package(shape, isVoicePin);

    const signals = voices.map((voice) => {
      const place = places.find(({ side, index }) => side === voice.side && index === voice.pin);

      if (place === undefined) {
        throw new Error(`${shape.name} has no pin ${voice.pin} on its ${voice.side} side.`);
      }

      const end = voice.path[voice.path.length - 1];
      const path = [place.at, ...voice.path];
      this.bin.add("metal", "#c98f4a", ribbon(path, 0.022), [0, 0, 0.0026]);
      this.bin.add("metal", "#d9b26a", new RingGeometry(0.012, 0.03, 24), [...end, 0.0034]);

      const pin = pinGeometry(shape).rotateZ(place.angle).translate(...place.at, 0);
      const signal = new Signal({ color: voice.color, pin, pinAt: place.at, path });
      this.#group.add(signal.object);

      return signal;
    });

    const face = canvasTexture(1536, Math.round((1536 * height) / width), (context, w, h) =>
      drawChipFace(context, w, h, shape),
    );
    this.bin.addMesh(
      new Mesh(sheet(width - 0.02, height - 0.02), new MeshStandardMaterial({ map: face, roughness: 0.55 })),
      [...at, CHIP_HEIGHT + 0.0008],
    );

    return { at, width, height, faceZ: CHIP_HEIGHT, signals };
  }

  #package(shape: ChipShape, isLeftOut: (place: PinPlace) => boolean): PinPlace[] {
    const { at, width, height } = shape;
    const places = pinPlaces(shape);
    this.footprint(at, width + 0.1, height + 0.1);
    this.#outlines.push({ at, width: width + 0.18, height: height + 0.18 });
    this.bin.add("matte", EPOXY, block(width, height, CHIP_HEIGHT - 0.02, 0.012), [...at, CHIP_HEIGHT / 2 + 0.01]);

    for (const place of places) {
      if (!isLeftOut(place)) {
        this.bin.add("metal", TIN, pinGeometry(shape), [...place.at, 0], [0, 0, place.angle]);
      }

      this.bin.add("metal", "#b9b6ae", rod(0.017, 0.008, 10, 0.011), [...place.at, 0.004]);
    }

    return places;
  }

  electrolytic(at: Vec2, radius: number, height: number, sleeve: string): void {
    this.footprint(at, radius * 2.3, radius * 2.3, true);
    this.bin.add("satin", sleeve, rod(radius, height * 0.94, 28), [...at, height * 0.47]);
    this.bin.add("satin", "#d8d5cb", block(radius * 0.5, 0.004, height * 0.86), [at[0], at[1] - radius, height * 0.47]);
    this.bin.add("metal", "#d5d3cc", rod(radius * 0.9, height * 0.06, 28, radius * 0.84), [...at, height * 0.97]);
    this.bin.add("matte", "#77756f", block(radius * 1.3, 0.006, 0.002), [...at, height + 0.0005]);
    this.bin.add("matte", "#77756f", block(0.006, radius * 1.3, 0.002), [...at, height + 0.0005]);
  }

  resistor([x, y]: Vec2, bands: readonly string[], isUpright = false): void {
    const turn = isUpright ? Math.PI / 2 : 0;
    const along = (shift: number): Vec2 => (isUpright ? [x, y + shift] : [x + shift, y]);
    this.footprint([x, y], isUpright ? 0.07 : 0.2, isUpright ? 0.2 : 0.07);
    this.bin.add("satin", "#cfae7c", rod(0.024, 0.13, 14), [x, y, 0.032], [0, Math.PI / 2, turn]);
    this.bin.add("metal", TIN, block(0.24, 0.008, 0.008), [x, y, 0.032], [0, 0, turn]);
    bands.forEach((color, index) => {
      this.bin.add("satin", color, rod(0.0252, 0.011, 14), [...along(-0.04 + index * 0.027), 0.032], [0, Math.PI / 2, turn]);
    });
    this.via(along(-0.12));
    this.via(along(0.12));
  }

  ceramic(at: Vec2, color = "#c8823a", angle = 0): void {
    this.footprint(at, 0.1, 0.06);
    this.bin.add("satin", color, rod(0.05, 0.026, 20, 0.05), [...at, 0.07], [Math.PI / 2, 0, angle]);
  }

  /** A small surface-mount part. */
  surface([x, y]: Vec2, width: number, height: number, color: string): void {
    const isWide = width > height;
    this.footprint([x, y], width * 1.2, height * 1.2);
    this.bin.add("satin", color, block(width, height, 0.026), [x, y, 0.014]);
    const cap = isWide ? block(width * 0.24, height * 1.05, 0.03) : block(width * 1.05, height * 0.24, 0.03);
    const reach = isWide ? width * 0.42 : height * 0.42;
    this.bin.add("metal", TIN, cap.clone(), isWide ? [x - reach, y, 0.015] : [x, y - reach, 0.015]);
    this.bin.add("metal", TIN, cap, isWide ? [x + reach, y, 0.015] : [x, y + reach, 0.015]);
  }

  crystal(at: Vec2, width: number, height: number): void {
    this.footprint(at, width * 1.1, height * 1.1);
    this.bin.add("metal", "#c4c3bf", block(width, height, 0.11, Math.min(width, height) / 2 - 0.004), [...at, 0.065]);
  }

  build(): Group {
    this.bin.add("matte", this.#colors.mask, extrude(this.#shape, THICKNESS, 0), [0, 0, -THICKNESS / 2 - 0.001]);

    const scale = Math.min(TEXELS, 2048 / Math.max(this.#width, this.#height));
    const texture = canvasTexture(Math.round(this.#width * scale), Math.round(this.#height * scale), (context, w, h) =>
      this.#paint(context, w, h, scale),
    );
    const surface = new Mesh(
      flatShape(this.#shape, this.#width, this.#height),
      new MeshStandardMaterial({ map: texture, roughness: 0.42 }),
    );
    surface.receiveShadow = true;
    this.#group.add(surface, this.bin.build());

    return this.#group;
  }

  #paint(context: CanvasRenderingContext2D, width: number, height: number, scale: number): void {
    const x = (value: number) => width / 2 + value * scale;
    const y = (value: number) => height / 2 - value * scale;
    const noise = createNoise(21);

    context.fillStyle = this.#colors.mask;
    context.fillRect(0, 0, width, height);

    // Large copper pours read as slightly lighter patches under the mask.
    context.fillStyle = this.#colors.copper;
    context.globalAlpha = 0.16;
    for (let index = 0; index < 14; index += 1) {
      const w = (0.12 + noise() * 0.4) * width;
      const h = (0.06 + noise() * 0.22) * height;
      context.beginPath();
      context.roundRect(noise() * width - w / 2, noise() * height - h / 2, w, h, scale * 0.03);
      context.fill();
    }
    context.globalAlpha = 1;
    drawGrain(context, width, height, 0.05);

    context.save();
    // Drawn off the canvas so only the blurred shade lands on the board, without a hard edge.
    context.shadowColor = "rgb(0 0 0 / 0.92)";
    context.shadowBlur = scale * 0.09;
    context.shadowOffsetX = width * 2;
    context.fillStyle = "#000";
    for (const shadow of this.#shadows) {
      const w = shadow.width * scale;
      const h = shadow.height * scale;
      context.beginPath();
      context.roundRect(x(shadow.at[0]) - w / 2 - width * 2, y(shadow.at[1]) - h / 2, w, h, shadow.round ? w / 2 : scale * 0.02);
      context.fill();
    }
    context.restore();

    context.strokeStyle = this.#colors.silk;
    context.lineWidth = scale * 0.007;
    for (const outline of this.#outlines) {
      const w = outline.width * scale;
      const h = outline.height * scale;
      const arm = scale * 0.06;
      for (const [sideX, sideY] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const cornerX = x(outline.at[0]) + (sideX * w) / 2;
        const cornerY = y(outline.at[1]) + (sideY * h) / 2;
        context.beginPath();
        context.moveTo(cornerX - sideX * arm, cornerY);
        context.lineTo(cornerX, cornerY);
        context.lineTo(cornerX, cornerY - sideY * arm);
        context.stroke();
      }
    }

    context.fillStyle = this.#colors.silk;
    context.textAlign = "center";
    context.textBaseline = "middle";
    for (const { text, at, size } of this.#labels) {
      context.font = `600 ${size * scale}px ${SANS}`;
      context.fillText(text, x(at[0]), y(at[1]));
    }
  }
}

function pinPlaces({ at: [cx, cy], width, height, pins, quad }: ChipShape): PinPlace[] {
  const reach = quad === undefined ? 0.052 : 0.06;
  const across = (width - 0.06) / pins;
  const down = quad === undefined ? 0 : (height - 0.06) / quad;
  const row = (side: Side, count: number, place: (shift: number) => Vec2, step: number): PinPlace[] =>
    Array.from({ length: count }, (_, index) => ({
      side,
      index,
      at: place((index - (count - 1) / 2) * step),
      angle: SIDE_ANGLES[side],
    }));

  return [
    ...row("top", pins, (shift) => [cx + shift, cy + height / 2 + reach], across),
    ...row("bottom", pins, (shift) => [cx + shift, cy - height / 2 - reach], across),
    ...row("right", quad ?? 0, (shift) => [cx + width / 2 + reach, cy - shift], down),
    ...row("left", quad ?? 0, (shift) => [cx - width / 2 - reach, cy - shift], down),
  ];
}

/** One bent leg that points along +y. Its foot stands on the origin and its shoulder meets the package. */
function pinGeometry({ width, pins, quad }: ChipShape): BufferGeometry {
  const pitch = (width - 0.06) / pins;
  const parts =
    quad === undefined
      ? [
          block(pitch * 0.56, 0.062, 0.012).translate(0, -0.026, 0.056),
          block(pitch * 0.56, 0.012, 0.03).translate(0, 0, 0.045),
          block(pitch * 0.3, 0.01, 0.036).translate(0, 0, 0.016),
        ]
      : [
          block(pitch * 0.5, 0.034, 0.01).translate(0, -0.044, 0.046),
          block(pitch * 0.5, 0.01, 0.044).translate(0, -0.027, 0.028),
          block(pitch * 0.5, 0.044, 0.01).translate(0, -0.006, 0.009),
        ];

  return mergeGeometries(parts);
}

function drawChipFace(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  { name, code, quad }: SoundChipShape,
): void {
  context.fillStyle = EPOXY;
  context.fillRect(0, 0, width, height);
  drawGrain(context, width, height, 0.07);

  const isQuad = quad !== undefined;
  const brand = isQuad ? height * 0.115 : height * 0.17;
  const brandWidth = brand * WORDMARK_ASPECT;
  const nameSize = isQuad ? height * 0.19 : height * 0.36;

  context.fillStyle = "#d9d7cd";
  drawWordmark(context, (width - brandWidth) / 2, height * (isQuad ? 0.27 : 0.17), brand);
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  context.font = `700 ${nameSize}px ${SANS}`;
  context.fillText(name, width / 2, height * (isQuad ? 0.62 : 0.72));
  context.fillStyle = "#8f8d86";
  context.font = `500 ${height * (isQuad ? 0.065 : 0.1)}px ${SANS}`;
  context.fillText(code, width / 2, height * (isQuad ? 0.77 : 0.88));

  // The moulded dimple marks pin 1.
  const dimple = height * (isQuad ? 0.035 : 0.05);
  const inset = height * (isQuad ? 0.1 : 0.16);
  context.fillStyle = "#0c0c0e";
  context.beginPath();
  context.arc(inset, height - inset, dimple, 0, Math.PI * 2);
  context.fill();

  if (!isQuad) {
    context.beginPath();
    context.arc(0, height / 2, height * 0.12, -Math.PI / 2, Math.PI / 2);
    context.fill();
  }
}
