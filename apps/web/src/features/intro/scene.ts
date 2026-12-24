import type { MachineId } from "@ochoit/engine";
import {
  ACESFilmicToneMapping,
  Color,
  Euler,
  Material,
  MathUtils,
  Matrix3,
  Mesh,
  PCFShadowMap,
  PerspectiveCamera,
  Quaternion,
  Scene,
  ShaderMaterial,
  Texture,
  Vector3,
  WebGLRenderer,
} from "three";
import type { SoundChip } from "./board";
import { coverDistance, createCameraPath, frame } from "./camera-path";
import { consoles } from "./consoles";
import { sheet, type Vec3 } from "./geometry";
import { createFloor, createLights, createReflections } from "./studio";

const DURATION = 6.4;
const MAX_PIXEL_RATIO = 2;

export interface IntroScene {
  duration: number;
  /**
   * Settles once the shaders are compiled, off the main thread where the browser can. Drawing earlier works, but on a
   * first visit it freezes the page for about two seconds.
   */
  ready: Promise<void>;
  /** Draws the frame at `seconds`. The same time always draws the same frame. */
  seek(seconds: number): void;
  resize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}

export interface IntroSceneOptions {
  /** For the hardware picker's still: a clear background, with only the contact shadow of the studio left. */
  isCutout?: boolean;
}

/** 0 before `from`, 1 after `to`, eased at both ends. */
function ramp(seconds: number, from: number, to: number): number {
  return MathUtils.smootherstep(seconds, from, to);
}

export function createIntroScene(
  canvas: HTMLCanvasElement,
  machineId: MachineId,
  { isCutout = false }: IntroSceneOptions = {},
): IntroScene {
  const model = consoles[machineId];
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: isCutout,
    preserveDrawingBuffer: isCutout,
    powerPreference: "high-performance",
  });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const { base, lid, board, size } = model.build();
  const { chip } = board;
  const scene = new Scene();
  const reflections = createReflections(renderer);
  scene.environment = reflections.texture;
  scene.environmentIntensity = 0.62;

  const floor = createFloor(model.floor, size);
  scene.add(base, lid, createLights(Math.hypot(...size), size[1]), floor.contact);
  if (!isCutout) {
    scene.background = new Color(model.floor.dark);
    scene.add(floor.pool, floor.cast);
  }

  const screen = createScreen(chip, model.screenColor);
  board.group.add(screen);
  scene.updateMatrixWorld(true);

  const camera = new PerspectiveCamera(27, 1);
  let flyCamera = createCameraPath(planShots());
  let shown = 0;

  function planShots() {
    const corners = boxCorners([-size[0] / 2, 0, -size[2] / 2], [size[0] / 2, size[1], size[2] / 2]);
    const turn = new Matrix3().getNormalMatrix(board.group.matrixWorld);
    const onChip = (x: number, y: number, z: number) =>
      board.group.localToWorld(new Vector3(chip.at[0] + x, chip.at[1] + y, z));
    const aim = (x: number, y: number, z: number) => new Vector3(x, y, z).applyMatrix3(turn).normalize();
    const around = (scale: number) =>
      [-1, 1].flatMap((x) =>
        [-1, 1].map((y) => onChip(x * (chip.width / 2 + 0.08) * scale, y * (chip.height / 2 + 0.08) * scale, chip.faceZ)),
      );
    const up = new Vector3(0, 1, 0);
    const chipUp = aim(0, 1, 0);
    const hero = new Vector3(...model.heroFrom);
    const heroFill = camera.aspect < 1 ? 0.88 : 0.76;
    const start = frame(camera, corners, hero, up, heroFill);

    return [
      { at: 0, ...start },
      { at: 1.25, ...frame(camera, corners, hero.clone().multiplyScalar(0.8).add(new Vector3(...model.openFrom).multiplyScalar(0.2)), up, heroFill * 1.09) },
      { at: 2.4, ...frame(camera, corners, new Vector3(...model.openFrom), up, heroFill * 0.92, -0.2) },
      { at: 3.5, ...frame(camera, around(2.3), aim(-0.42, -0.72, 1), chipUp.clone().lerp(up, 0.25), 0.95) },
      { at: 4.5, ...frame(camera, around(1), aim(-0.2, -0.42, 1), chipUp, 0.74) },
      { at: 5.5, ...frame(camera, around(1), aim(0.02, -0.14, 1), chipUp, 0.86) },
      {
        at: DURATION,
        target: onChip(0, 0, chip.faceZ),
        from: aim(0, 0, 1),
        up: chipUp,
        distance: coverDistance(camera, chip.width, chip.height) * 0.72,
      },
    ];
  }

  const lidHome = lid.position.clone();
  const lidLift = new Vector3(...model.lidLift);
  const lidAway = new Vector3(...model.lidAway.at).sub(lidLift);
  const lidTurn = new Quaternion().setFromEuler(new Euler(...model.lidAway.turn));

  function seek(seconds: number): void {
    const time = MathUtils.clamp(seconds, 0, DURATION);
    shown = time;

    const lifted = ramp(time, 1.1, 2.15);
    const away = ramp(time, 1.6, 3.05);
    const tilted = ramp(time, 1.3, 2.75);
    lid.position.copy(lidHome).addScaledVector(lidLift, lifted).addScaledVector(lidAway, away);
    lid.quaternion.identity().slerp(lidTurn, tilted);
    lid.visible = time < 3.4;

    chip.signals.forEach((signal, index) => {
      const start = 2.75 + index * 0.16;
      signal.set(ramp(time, start, start + 1.05), ramp(time, 4.35 + index * 0.2, 4.55 + index * 0.2), time);
    });

    screen.visible = time > 5.6;
    screen.material.uniforms.progress.value = MathUtils.smoothstep(time, 5.6, 6.38);

    flyCamera(camera, time);
    renderer.render(scene, camera);
  }

  function free(): void {
    scene.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        disposeMaterial(object.material);
      }
    });
    reflections.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  let isReady = false;
  const ready = renderer.compileAsync(scene, camera).then(() => {
    isReady = true;
  });

  return {
    duration: DURATION,
    ready,
    seek,
    resize(width, height, pixelRatio) {
      renderer.setPixelRatio(Math.min(pixelRatio, MAX_PIXEL_RATIO));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      flyCamera = createCameraPath(planShots());
      seek(shown);
    },
    dispose() {
      // three.js keeps polling the materials it compiles and throws when they are gone.
      if (isReady) {
        free();
      } else {
        void ready.then(free);
      }
    },
  };
}

function disposeMaterial(material: Material): void {
  for (const value of Object.values(material)) {
    if (value instanceof Texture) {
      value.dispose();
    }
  }
  material.dispose();
}

function boxCorners([ax, ay, az]: Vec3, [bx, by, bz]: Vec3): Vector3[] {
  return [ax, bx].flatMap((x) => [ay, by].flatMap((y) => [az, bz].map((z) => new Vector3(x, y, z))));
}

/** The chip's face turning into the editor's screen, one square pixel at a time from the middle outwards. */
function createScreen(chip: SoundChip, color: string): Mesh<ReturnType<typeof sheet>, ShaderMaterial> {
  const material = new ShaderMaterial({
    uniforms: {
      color: { value: new Color(color) },
      progress: { value: 0 },
      cells: { value: [Math.round(chip.width * 44), Math.round(chip.height * 44)] },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float progress;
      uniform vec2 cells;
      varying vec2 vUv;
      void main() {
        vec2 place = vUv * cells;
        vec2 cell = floor(place);
        vec2 middle = (cell + 0.5) / cells - 0.5;
        float order = length(middle * vec2(cells.x / cells.y, 1.0)) * 0.55
          + fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453) * 0.28;
        float grown = ceil(smoothstep(order * 0.8, order * 0.8 + 0.2, progress) * 4.0) / 4.0;
        vec2 side = abs(place - cell - 0.5);
        if (grown <= 0.0 || max(side.x, side.y) > grown * 0.52) discard;
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
    toneMapped: false,
  });
  const mesh = new Mesh(sheet(chip.width, chip.height), material);
  mesh.position.set(chip.at[0], chip.at[1], chip.faceZ + 0.0025);

  return mesh;
}
