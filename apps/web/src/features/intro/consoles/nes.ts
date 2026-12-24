import { Group, ShapeGeometry } from "three";
import { BoardBuilder, type SoundChip } from "../board";
import {
  block,
  type Corners,
  extrude,
  rectHole,
  rod,
  roundedRect,
  slotShape,
  taper,
  type Vec3,
} from "../geometry";
import { PartBin } from "../part-bin";
import { canvasTexture, drawWordmark, SANS, WORDMARK_ASPECT } from "../print";
import type { ConsoleModel } from "./model";

const WIDTH = 2.56;
const DEPTH = 2;
const FOOT = 0.035;
const BASE_HEIGHT = 0.44;
const LID_HEIGHT = 0.44;
const BASE_TAPER = 0.9;

const LIGHT = "#c6c1b6";
const MID = "#87827b";
const DARK = "#403d3d";
const BLACK = "#1f1d20";
const RED = "#d4212b";

const WALL: Corners = 0.07;

/** A rectangular tube, open at the top and bottom, standing on y = 0. */
function shell(width: number, depth: number, height: number, thickness: number, bevel: number) {
  const outline = roundedRect(width, depth, WALL);
  outline.holes.push(rectHole([0, 0], width - thickness * 2, depth - thickness * 2, 0.03));
  return extrude(outline, height, bevel).rotateX(-Math.PI / 2).translate(0, height / 2, 0);
}

function plate(width: number, depth: number, height: number, bevel: number) {
  return extrude(roundedRect(width, depth, WALL), height, bevel).rotateX(-Math.PI / 2).translate(0, height / 2, 0);
}

function buildLid(): Group {
  const bin = new PartBin();
  bin.add("matte", LIGHT, shell(WIDTH, DEPTH, LID_HEIGHT - 0.02, 0.06, 0.012));
  bin.add("matte", LIGHT, plate(WIDTH, DEPTH, 0.07, 0.026), [0, LID_HEIGHT - 0.07, 0]);
  for (let index = 0; index < 9; index += 1) {
    const slot = new ShapeGeometry(slotShape([0.62 + index * 0.066, 0.25], 1.15, 0.03, Math.PI / 2));
    bin.add("rubber", "#0f0e10", slot.rotateX(-Math.PI / 2), [0, LID_HEIGHT + 0.001, 0]);
  }

  const front = DEPTH / 2;
  bin.add("matte", BLACK, block(1.66, 0.37, 0.02), [-0.37, 0.2, front - 0.004]);
  bin.add("satin", DARK, extrude(roundedRect(1.6, 0.33, 0.025), 0.05, 0.014), [-0.37, 0.205, front + 0.012]);
  bin.add("satin", DARK, extrude(roundedRect(1.6, 0.05, 0.02), 0.05, 0.014), [-0.37, 0.065, front + 0.034]);
  bin.add("matte", "#8d8881", block(0.008, 0.38, 0.01), [0.56, 0.2, front]);

  bin.add("matte", "#8d8881", block(0.008, 0.004, DEPTH - 0.12), [0.5, LID_HEIGHT, 0]);

  const wordmark = canvasTexture(512, Math.round(512 / WORDMARK_ASPECT) + 4, (context, width) => {
    context.fillStyle = RED;
    drawWordmark(context, 0, 0, width / WORDMARK_ASPECT);
  });
  bin.print(wordmark, 0.56, 0.56 / WORDMARK_ASPECT, [-0.82, 0.21, front + 0.0385]);

  return bin.build();
}

/** Places a part on the sloped front of the base, `out` in front of it. */
function onFront(x: number, y: number, out: number): [Vec3, Vec3] {
  const scale = BASE_TAPER + (y / BASE_HEIGHT) * (1 - BASE_TAPER);
  const slope = Math.atan(((1 - BASE_TAPER) * DEPTH) / 2 / BASE_HEIGHT);
  return [
    [x, FOOT + y - Math.sin(slope) * out, (DEPTH / 2) * scale + Math.cos(slope) * out],
    [slope, 0, 0],
  ];
}

function buildBase(): Group {
  const bin = new PartBin();
  const body = shell(WIDTH, DEPTH, BASE_HEIGHT, 0.06, 0.014);
  bin.add("matte", MID, taper(body, BASE_HEIGHT, BASE_TAPER), [0, FOOT, 0]);
  bin.add("matte", "#6f6b66", plate(WIDTH * BASE_TAPER - 0.04, DEPTH * BASE_TAPER - 0.04, 0.05, 0.01), [0, FOOT, 0]);
  bin.add("matte", BLACK, shell(WIDTH - 0.03, DEPTH - 0.03, 0.03, 0.05, 0), [0, FOOT + BASE_HEIGHT - 0.006, 0]);

  for (const x of [-0.9, 0.9]) {
    for (const z of [-0.65, 0.65]) {
      bin.add("rubber", BLACK, rod(0.09, FOOT + 0.01).rotateX(Math.PI / 2), [x, FOOT / 2, z]);
    }
  }

  const bandY = 0.225;
  bin.add("satin", BLACK, extrude(roundedRect(2.3, 0.3, 0.03), 0.04, 0.01), ...onFront(0, bandY, 0.004));

  for (const x of [-0.78, -0.46]) {
    bin.add("matte", "#0d0c0d", block(0.25, 0.13, 0.02, 0.008), ...onFront(x, bandY + 0.03, 0.02));
    bin.add("satin", "#b9b4aa", block(0.225, 0.105, 0.07, 0.016), ...onFront(x, bandY + 0.03, 0.035));
  }
  bin.add("gloss", "#ff3b30", rod(0.018, 0.02, 16), ...onFront(-1.0, bandY + 0.03, 0.026));

  for (const x of [0.36, 0.84]) {
    bin.add("satin", "#5b5753", extrude(roundedRect(0.38, 0.2, 0.03), 0.05, 0.012), ...onFront(x, bandY + 0.018, 0.02));
    bin.add("matte", "#0b0b0c", block(0.3, 0.13, 0.01), ...onFront(x, bandY + 0.018, 0.042));

    for (const [column, row] of [[-1.5, 1], [-0.5, 1], [0.5, 1], [-1.5, -1], [-0.5, -1], [0.5, -1], [1.5, -1]]) {
      bin.add("metal", "#cfc6b0", rod(0.013, 0.02, 12), ...onFront(x + column * 0.066, bandY + 0.018 + row * 0.03, 0.05));
    }
  }

  const words = canvasTexture(1380, 180, (context, width, height) => {
    const scale = width / 2.3;
    context.fillStyle = "#ff4b4f";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.font = `700 ${0.052 * scale}px ${SANS}`;
    context.fillText("POWER", width / 2 - 0.78 * scale, height * 0.82);
    context.fillText("RESET", width / 2 - 0.46 * scale, height * 0.82);
    context.fillText("1", width / 2 + 0.36 * scale, height * 0.88);
    context.fillText("2", width / 2 + 0.84 * scale, height * 0.88);
  });
  bin.print(words, 2.3, 0.3, ...onFront(0, bandY, 0.0255));

  return bin.build();
}

function buildBoard(): { group: Group; chip: SoundChip } {
  const width = 2.2;
  const height = 1.66;
  const board = new BoardBuilder(roundedRect(width, height, 0.04), width, height, {
    mask: "#14603a",
    copper: "#2b8a55",
    silk: "#dfe8d8",
  });

  const chip = board.soundChip({
    at: [0.52, -0.17],
    width: 0.8,
    height: 0.36,
    pins: 14,
    name: "2A03",
    code: "SOUND  ·  8543",
    voices: [
      { color: "#fca044", side: "bottom", pin: 2, path: [[0.282, -0.5], [0.13, -0.659], [0.02, -0.659]] },
      { color: "#3cbcfc", side: "bottom", pin: 5, path: [[0.44, -0.6], [0.36, -0.68]] },
      { color: "#58d854", side: "bottom", pin: 8, path: [[0.6, -0.54], [0.68, -0.62], [0.68, -0.7]] },
      { color: "#b8b8c8", side: "bottom", pin: 11, path: [[0.757, -0.47], [0.9, -0.613], [0.99, -0.613]] },
      { color: "#f878f8", side: "top", pin: 12, path: [[0.81, 0.1], [0.87, 0.16], [1, 0.16], [1.05, 0.11], [1.05, -0.36]] },
    ],
  });

  board.chip({ at: [0.52, 0.37], width: 0.74, height: 0.24, pins: 14 }, "2C02");
  board.chip({ at: [0.2, 0.68], width: 0.36, height: 0.14, pins: 8 }, "RAM");
  board.crystal([0.98, 0.4], 0.1, 0.22);

  board.bin.add("metal", "#c9c8c2", block(0.5, 0.22, 0.2, 0.012), [0.8, 0.67, 0.11]);
  board.footprint([0.8, 0.67], 0.52, 0.24);
  for (const x of [0.66, 0.8, 0.94]) {
    board.bin.add("matte", "#55534e", rod(0.022, 0.002, 16), [x, 0.67, 0.211]);
  }

  board.electrolytic([0.02, -0.75], 0.058, 0.19, "#22335e");
  board.electrolytic([0.2, -0.73], 0.05, 0.16, "#22335e");
  board.electrolytic([0.99, -0.72], 0.062, 0.2, "#1d1d20");
  board.ceramic([0.52, -0.72], "#d08a3e");
  board.ceramic([0.84, -0.74], "#d08a3e");
  board.resistor([0.36, -0.77], ["#7a3b16", "#111111", "#d33a2c", "#c9a13b"]);
  board.label("U6", [0.11, -0.46]);

  board.bus([[0.28, 0.06], [0.28, 0.13], [0.28, 0.2]], 6, 0.05);
  board.bus([[0.6, 0.06], [0.6, 0.12], [0.62, 0.14], [0.62, 0.2]], 6, 0.05);
  board.bus([[0.05, -0.32], [0.05, 0.4], [0.12, 0.47], [0.12, 0.56]], 5);
  board.bus([[0.4, 0.56], [0.4, 0.6], [0.52, 0.72], [0.52, 0.79]], 4);

  buildCartridgeTray(board);

  return { group: board.build(), chip };
}

function buildCartridgeTray(board: BoardBuilder): void {
  const { bin } = board;
  const x = -0.57;
  board.footprint([x, -0.05], 1, 1.42);
  bin.add("matte", "#262527", block(0.98, 1.2, 0.03, 0.01), [x, -0.15, 0.075]);

  for (const side of [-1, 1]) {
    bin.add("matte", "#2f2d30", block(0.06, 1.24, 0.2, 0.012), [x + side * 0.46, -0.15, 0.13]);
    bin.add("metal", "#cdbb8a", block(0.02, 0.5, 0.02), [x + side * 0.4, -0.3, 0.12]);
  }
  bin.add("matte", "#2f2d30", block(0.98, 0.08, 0.1, 0.012), [x, -0.74, 0.1]);

  bin.add("satin", "#141416", block(1, 0.2, 0.22, 0.016), [x, 0.56, 0.12]);
  bin.add("matte", "#050506", block(0.9, 0.02, 0.08), [x, 0.455, 0.13]);
  for (let index = 0; index < 30; index += 1) {
    const at = x + (index - 14.5) * 0.029;
    bin.add("metal", "#e2b95c", block(0.014, 0.05, 0.05), [at, 0.44, 0.115]);
    bin.add("metal", "#e2b95c", block(0.012, 0.06, 0.01), [at, 0.69, 0.02]);
  }

  buildCartridge(bin, x);
}

/** A game half pushed into the slot, which tells a newcomer what the slot is for. */
function buildCartridge(bin: PartBin, x: number): void {
  const y = -0.06;
  const top = 0.19;
  const shape = extrude(roundedRect(0.78, 0.94, 0.02), 0.09, 0.012);
  bin.add("matte", "#7b7774", shape, [x, y, top - 0.045]);
  for (let index = 0; index < 5; index += 1) {
    bin.add("matte", "#5d5a58", block(0.07, 0.012, 0.004), [x - 0.32, y + 0.36 - index * 0.03, top]);
    bin.add("matte", "#5d5a58", block(0.07, 0.012, 0.004), [x + 0.32, y + 0.36 - index * 0.03, top]);
  }

  const art = canvasTexture(400, 544, (context, width, height) => {
    const dot = width / 25;
    context.fillStyle = "#12122a";
    context.fillRect(0, 0, width, height);
    context.fillStyle = "#e8e2d2";
    drawWordmark(context, dot * 3, dot * 3, (dot * 19) / WORDMARK_ASPECT);
    const bars = [5, 9, 7, 12, 15, 11, 8, 13, 6, 10];
    const colors = ["#fca044", "#3cbcfc", "#58d854", "#f878f8"];
    bars.forEach((bar, column) => {
      for (let step = 0; step < bar; step += 1) {
        context.fillStyle = colors[Math.min(3, Math.floor(step / 4))];
        context.fillRect((3 + column * 2) * dot, height - (4 + step * 1.6) * dot, dot * 1.5, dot * 1.1);
      }
    });
    context.fillStyle = RED;
    context.fillRect(0, height - dot * 1.4, width, dot * 1.4);
  });
  bin.print(art, 0.5, 0.68, [x, y - 0.06, top + 0.001]);
}

export const nesConsole: ConsoleModel = {
  screenColor: "#0a0a12",
  floor: { lit: "#5d566c", dark: "#1a1822" },
  heroFrom: [-0.62, 0.52, 1],
  openFrom: [-0.3, 0.95, 1],
  lidLift: [0, 0.5, 0],
  lidAway: { at: [0.25, 1.05, -2.4], turn: [-1.2, 0.12, 0] },
  build() {
    const lid = new Group();
    lid.position.set(0, FOOT + BASE_HEIGHT + 0.018, 0);
    lid.add(buildLid());

    const { group, chip } = buildBoard();
    group.rotation.x = -Math.PI / 2;
    group.position.y = FOOT + 0.16;

    const base = new Group();
    base.add(buildBase(), group);

    return { base, lid, board: { group, chip }, size: [WIDTH, FOOT + BASE_HEIGHT + LID_HEIGHT + 0.02, DEPTH] };
  },
};
