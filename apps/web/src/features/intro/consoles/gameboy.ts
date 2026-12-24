import { Group, Mesh, MeshStandardMaterial, ShapeGeometry } from "three";
import { BoardBuilder, type SoundChip } from "../board";
import {
  block,
  circleHole,
  type Corners,
  crossShape,
  extrude,
  rectHole,
  rod,
  ribbon,
  roundedRect,
  sheet,
  slotShape,
  type Vec2,
} from "../geometry";
import { PartBin } from "../part-bin";
import { canvasTexture, drawWordmark, SANS, WORDMARK_ASPECT } from "../print";
import type { ConsoleModel } from "./model";

const WIDTH = 1.5;
const HEIGHT = 2.47;
const DEPTH = 0.53;
const FACE = DEPTH / 2;
const SEAM = 0.03;
const CORNERS: Corners = [0.08, 0.08, 0.42, 0.08];

const GREY = "#c9c4b6";
const GREY_SHADE = "#a9a498";
const SLATE = "#55586b";
const MAROON = "#93204f";
const NAVY = "#2c3073";
const BLACK = "#19191b";
const LCD = "#9aad2b";
const LCD_INK = ["#2c3d12", "#4d6318", "#6c8420", "#839a26"];

const SCREEN: Vec2 = [0, 0.62];
const SCREEN_SIZE: Vec2 = [0.8, 0.72];
const BEZEL: Vec2 = [0, 0.64];
const BEZEL_SIZE: Vec2 = [1.28, 0.98];
const PAD: Vec2 = [-0.43, -0.3];
const BUTTONS: Record<"A" | "B", Vec2> = { A: [0.52, -0.2], B: [0.23, -0.33] };
const PILLS: Record<"SELECT" | "START", Vec2> = { SELECT: [-0.24, -0.79], START: [0.09, -0.79] };
const TILT = Math.atan2(0.13, 0.29);
const SLITS = Array.from({ length: 6 }, (_, index): Vec2 => [0.25 + index * 0.068, -0.99 + index * 0.03]);

function shell(depth: number, thickness: number, bevel: number) {
  const outline = roundedRect(WIDTH, HEIGHT, CORNERS);
  outline.holes.push(rectHole([0, 0], WIDTH - thickness * 2, HEIGHT - thickness * 2, [0.05, 0.05, 0.36, 0.05]));
  return extrude(outline, depth, bevel, 20);
}

function buildLid(): Group {
  const bin = new PartBin();
  const depth = FACE - SEAM;
  const plate = 0.07;
  bin.add("matte", GREY, shell(depth - 0.03, 0.05, 0.006), [0, 0, SEAM + (depth - 0.03) / 2]);

  const face = roundedRect(WIDTH, HEIGHT, CORNERS);
  face.holes.push(
    rectHole(SCREEN, SCREEN_SIZE[0] + 0.04, SCREEN_SIZE[1] + 0.04, 0.02),
    circleHole(BUTTONS.A, 0.14),
    circleHole(BUTTONS.B, 0.14),
  );
  bin.add("matte", GREY, extrude(face, plate, 0.03, 20), [0, 0, FACE - plate / 2]);
  for (const slit of SLITS) {
    bin.add("rubber", "#0c0b0a", new ShapeGeometry(slotShape(slit, 0.3, 0.034, Math.PI / 3)), [0, 0, FACE + 0.001]);
    bin.add("matte", "#e2ddd0", ribbon(slitEdge(slit), 0.005), [0, 0, FACE + 0.0015]);
  }
  bin.add("matte", GREY_SHADE, block(0.64, 0.5, 0.01), [0.38, -0.27, FACE - plate - 0.006]);

  const bezel = roundedRect(BEZEL_SIZE[0], BEZEL_SIZE[1], [0.06, 0.06, 0.22, 0.06]);
  const window: Vec2 = [SCREEN[0] - BEZEL[0], SCREEN[1] - BEZEL[1]];
  bezel.holes.push(rectHole(window, SCREEN_SIZE[0], SCREEN_SIZE[1], 0.015));
  bin.add("satin", SLATE, extrude(bezel, 0.03, 0.006, 16), [...BEZEL, FACE - 0.004]);

  bin.add("satin", BLACK, extrude(crossShape(0.46, 0.155, 0.024), 0.1, 0.018), [...PAD, FACE + 0.02]);
  bin.add("matte", "#0f0f10", rod(0.045, 0.002, 24), [...PAD, FACE + 0.0705]);
  for (const [x, y, turn] of [[0, 0.155, 0], [0.155, 0, -Math.PI / 2], [0, -0.155, Math.PI], [-0.155, 0, Math.PI / 2]]) {
    bin.add("matte", "#2b2b2e", rod(0.026, 0.002, 3).rotateZ(Math.PI), [PAD[0] + x, PAD[1] + y, FACE + 0.0705], [0, 0, turn]);
  }

  for (const at of Object.values(BUTTONS)) {
    bin.add("satin", MAROON, extrude(slotShape([0, 0], 0.2501, 0.25, 0), 0.12, 0.022, 24), [...at, FACE + 0.005]);
  }
  for (const at of Object.values(PILLS)) {
    bin.add("rubber", "#77737a", extrude(slotShape([0, 0], 0.27, 0.075, TILT), 0.05, 0.016, 12), [...at, FACE + 0.008]);
  }
  bin.add("gloss", "#ff2d2d", rod(0.022, 0.01, 20), [-0.525, 0.78, FACE + 0.012]);

  const pane = new Mesh(
    sheet(SCREEN_SIZE[0], SCREEN_SIZE[1]),
    new MeshStandardMaterial({ color: "#dfe8c8", roughness: 0.08, transparent: true, opacity: 0.14 }),
  );
  bin.addMesh(pane, [...SCREEN, FACE - 0.006]);

  const print = canvasTexture(1200, Math.round((1200 * HEIGHT) / WIDTH), drawFacePrint);
  bin.print(print, WIDTH, HEIGHT, [0, 0, FACE + 0.0125]);

  return bin.build();
}

/** The lit lip along the lower right side of a speaker slit, which makes it read as cut into the shell. */
function slitEdge([x, y]: Vec2): Vec2[] {
  const reach = 0.13;
  const dx = Math.cos(Math.PI / 3);
  const dy = Math.sin(Math.PI / 3);
  const side = 0.018;
  return [
    [x - dx * reach + dy * side, y - dy * reach - dx * side],
    [x + dx * reach + dy * side, y + dy * reach - dx * side],
  ];
}

function drawFacePrint(context: CanvasRenderingContext2D, width: number, height: number): void {
  const scale = width / WIDTH;
  const x = (value: number) => width / 2 + value * scale;
  const y = (value: number) => height / 2 - value * scale;
  const write = (text: string, at: Vec2, size: number, color: string, angle = 0, spacing = 0) => {
    context.save();
    context.translate(x(at[0]), y(at[1]));
    context.rotate(-angle);
    context.fillStyle = color;
    context.letterSpacing = `${spacing * scale}px`;
    context.font = `700 ${size * scale}px ${SANS}`;
    context.fillText(text, 0, 0);
    context.restore();
  };
  context.textAlign = "center";
  context.textBaseline = "middle";

  // Soft contact shade around the keys, which the one shadow map is too coarse to give.
  context.save();
  context.shadowColor = "rgb(40 34 24 / 0.75)";
  context.shadowBlur = 0.05 * scale;
  context.fillStyle = "rgb(60 54 42 / 0.6)";
  const cross = (span: number, arm: number) => {
    context.fillRect(x(PAD[0] - span / 2), y(PAD[1] + arm / 2), span * scale, arm * scale);
    context.fillRect(x(PAD[0] - arm / 2), y(PAD[1] + span / 2), arm * scale, span * scale);
  };
  cross(0.44, 0.14);
  for (const at of Object.values(PILLS)) {
    context.lineCap = "round";
    context.lineWidth = 0.08 * scale;
    context.strokeStyle = "rgb(60 54 42 / 0.6)";
    context.beginPath();
    context.moveTo(x(at[0] - Math.cos(TILT) * 0.1), y(at[1] - Math.sin(TILT) * 0.1));
    context.lineTo(x(at[0] + Math.cos(TILT) * 0.1), y(at[1] + Math.sin(TILT) * 0.1));
    context.stroke();
  }
  context.restore();

  context.fillStyle = "rgb(70 64 52 / 0.55)";
  context.fillRect(x(-0.73), y(1.145), 1.46 * scale, 0.008 * scale);
  context.fillRect(x(-0.62), y(1.215), 0.008 * scale, 0.07 * scale);
  context.fillRect(x(0.62), y(1.215), 0.008 * scale, 0.07 * scale);

  const lineTop = BEZEL[1] + BEZEL_SIZE[1] / 2 - 0.05;
  for (const [color, drop] of [["#a3305f", 0], ["#3a3f96", 0.026]] as const) {
    context.fillStyle = color;
    context.fillRect(x(-0.57), y(lineTop - drop), 0.38 * scale, 0.013 * scale);
    context.fillRect(x(0.47), y(lineTop - drop), 0.1 * scale, 0.013 * scale);
  }
  write("DOT MATRIX WITH STEREO SOUND", [0.14, lineTop - 0.02], 0.034, "#cfd1de", 0, 0.002);
  write("BATTERY", [-0.525, 0.72], 0.03, "#cfd1de");

  context.fillStyle = NAVY;
  const mark = 0.078;
  drawWordmark(context, x(-0.62), y(0.11), mark * scale);
  write("8-BIT", [-0.62 + mark * WORDMARK_ASPECT + 0.14, 0.068], 0.06, NAVY);

  for (const [name, at] of Object.entries(BUTTONS)) {
    write(name, [at[0] + 0.07, at[1] - 0.17], 0.07, NAVY, TILT);
  }
  for (const [name, at] of Object.entries(PILLS)) {
    write(name, [at[0] + 0.03, at[1] - 0.09], 0.05, NAVY, TILT);
  }
}

function buildShell(): Group {
  const bin = new PartBin();
  const depth = SEAM + FACE;
  bin.add("matte", GREY, shell(depth, 0.05, 0.02), [0, 0, SEAM - depth / 2]);
  bin.add("matte", GREY_SHADE, extrude(roundedRect(WIDTH - 0.02, HEIGHT - 0.02, CORNERS), 0.05, 0.02, 20), [0, 0, 0.028 - FACE]);
  bin.add("matte", "#4a473f", block(0.02, 0.24, 0.13, 0.008), [WIDTH / 2, 0.25, -0.03]);
  bin.add("rubber", "#5b5862", rod(0.13, 0.04, 40).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), [WIDTH / 2 - 0.115, 0.62, -0.02]);
  bin.add("rubber", "#5b5862", block(0.16, 0.05, 0.07, 0.012), [-0.5, HEIGHT / 2 + 0.006, -0.03]);

  return bin.build();
}

function buildBoard(): { group: Group; chip: SoundChip } {
  const width = 1.36;
  const height = 2.3;
  const board = new BoardBuilder(roundedRect(width, height, [0.05, 0.05, 0.36, 0.05]), width, height, {
    mask: "#1a4a2b",
    copper: "#357a4b",
    silk: "#c8d3b4",
  });
  const { bin } = board;

  const chip = board.soundChip({
    at: [0, -0.38],
    width: 0.5,
    height: 0.5,
    pins: 14,
    quad: 14,
    name: "DMG-CPU",
    code: "SOUND  ·  8926",
    voices: [
      { color: "#e8f59c", side: "left", pin: 4, path: [[-0.4, -0.299], [-0.5, -0.399], [-0.5, -0.56]] },
      { color: "#c9dc55", side: "bottom", pin: 3, path: [[-0.11, -0.74], [-0.24, -0.87], [-0.36, -0.87]] },
      { color: "#a9c02a", side: "bottom", pin: 9, path: [[0.079, -0.93], [0.02, -0.989], [-0.08, -0.989]] },
      { color: "#8fa31a", side: "right", pin: 4, path: [[0.42, -0.299], [0.54, -0.419], [0.54, -0.54]] },
    ],
  });

  const [screenX, screenY] = SCREEN;
  board.footprint(SCREEN, 1.06, 0.96);
  bin.add("metal", "#b9b8b2", block(1.04, 0.94, 0.15, 0.014), [screenX, screenY, 0.095]);
  bin.add("satin", "#24252a", block(0.97, 0.88, 0.045, 0.01), [screenX, screenY, 0.19]);
  const display = canvasTexture(720, 656, drawDisplay);
  bin.addMesh(
    new Mesh(
      sheet(0.9, 0.82),
      new MeshStandardMaterial({ map: display, color: "#c2c2c2", emissiveMap: display, emissive: "#ffffff", emissiveIntensity: 0.16, roughness: 0.35 }),
    ),
    [screenX, screenY, 0.2134],
  );
  bin.add("satin", "#d08a3a", block(0.56, 0.17, 0.006), [0, 0.105, 0.045], [0.5, 0, 0]);
  for (let index = 0; index < 15; index += 1) {
    bin.add("satin", "#a8641f", block(0.012, 0.17, 0.002), [(index - 7) * 0.036, 0.105, 0.0495], [0.5, 0, 0]);
  }

  bin.add("satin", "#151517", block(0.9, 0.09, 0.14, 0.012), [0, 1.09, 0.07]);
  for (let index = 0; index < 24; index += 1) {
    bin.add("metal", "#e2b95c", block(0.016, 0.03, 0.03), [(index - 11.5) * 0.035, 1.09, 0.13]);
  }

  const speaker: Vec2 = [0.37, -0.83];
  board.footprint(speaker, 0.5, 0.5, true);
  bin.add("metal", "#bdbbb4", extrude(slotShape([0, 0], 0.4601, 0.46, 0), 0.09, 0.012, 24), [...speaker, 0.045]);
  bin.add("rubber", "#232225", rod(0.2, 0.012, 40, 0.18), [...speaker, 0.094]);
  bin.add("satin", "#3a383d", rod(0.075, 0.03, 32, 0.05), [...speaker, 0.108]);

  board.chip({ at: [-0.47, -0.12], width: 0.26, height: 0.13, pins: 6 }, "RAM");
  board.chip({ at: [0.47, -0.12], width: 0.26, height: 0.13, pins: 6 }, "RAM");
  board.electrolytic([-0.52, -0.67], 0.062, 0.13, "#1f2f57");
  board.electrolytic([-0.46, -0.87], 0.062, 0.13, "#1f2f57");
  board.electrolytic([-0.2, -1.0], 0.055, 0.12, "#1d1d20");
  bin.add("satin", BLACK, block(0.2, 0.16, 0.13, 0.012), [-0.52, -1.07, 0.065]);
  bin.add("metal", "#c9b27a", rod(0.05, 0.1, 24).rotateX(Math.PI / 2), [-0.52, -1.12, 0.07]);
  for (const [x, y] of [[-0.6, -0.33], [-0.6, -0.42], [0.6, -0.3], [0.34, -0.55], [-0.34, -0.7], [-0.33, -0.55]]) {
    board.surface([x, y], 0.03, 0.055, x > 0 ? "#2a2a2d" : "#b9834b");
  }
  board.label("SP", [0.13, -1.05], 0.045);

  board.bus([[-0.1, -0.06], [-0.1, 0.06], [-0.1, 0.14]], 7, 0.03);
  board.bus([[0.13, -0.06], [0.13, 0.06], [0.13, 0.14]], 6, 0.03);
  board.bus([[0.3, -0.2], [0.36, -0.2], [0.36, 0.0], [0.42, 0.06], [0.42, 0.14]], 3);

  return { group: board.build(), chip };
}

/** What the little screen shows: the wordmark over a four-voice step pattern. */
function drawDisplay(context: CanvasRenderingContext2D, width: number, height: number): void {
  const dot = width / 180;
  context.fillStyle = LCD;
  context.fillRect(0, 0, width, height);

  const mark = 18 * dot;
  context.fillStyle = LCD_INK[0];
  drawWordmark(context, Math.round((width - mark * WORDMARK_ASPECT) / 2), 34 * dot, mark);

  ["#..#..#.#..#..#.", "#...#...##..#.#.", "##..##..#.#.##..", "#.##.#..#.##.#.#"].forEach((steps, voice) => {
    [...steps].forEach((step, index) => {
      context.fillStyle = step === "#" ? LCD_INK[voice % 3] : LCD_INK[3];
      const size = step === "#" ? 6 : 2;
      context.fillRect((28 + index * 7.6 + (6 - size) / 2) * dot, (76 + voice * 14 + (6 - size) / 2) * dot, size * dot, size * dot);
    });
  });

  context.fillStyle = "rgb(170 190 70 / 0.35)";
  for (let line = 0; line < width; line += dot) {
    context.fillRect(line, 0, 0.8, height);
    context.fillRect(0, line, width, 0.8);
  }
}

export const gameBoyConsole: ConsoleModel = {
  screenColor: "#8fa31a",
  floor: { lit: "#6b6a55", dark: "#1b1c17" },
  heroFrom: [0.52, 0.26, 1],
  openFrom: [0.3, 0.3, 1],
  lidLift: [0, 0.1, 0.5],
  lidAway: { at: [-1.7, 0.35, 1.1], turn: [-0.15, -0.9, 0.12] },
  build() {
    const middle = HEIGHT / 2;
    const lid = new Group();
    lid.position.y = middle;
    lid.add(buildLid());

    const { group, chip } = buildBoard();
    group.position.z = -0.03;

    const base = new Group();
    base.position.y = middle;
    base.add(buildShell(), group);

    return { base, lid, board: { group, chip }, size: [WIDTH, HEIGHT, DEPTH] };
  },
};
