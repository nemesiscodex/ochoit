import {
  type BufferGeometry,
  Color,
  type ColorRepresentation,
  Group,
  Mesh,
  MeshStandardMaterial,
  ShaderMaterial,
} from "three";
import { ribbon, sheet, type Vec2 } from "./geometry";

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const traceShader = /* glsl */ `
  uniform vec3 color;
  uniform float head;
  uniform float phase;
  uniform float core;
  varying vec2 vUv;
  void main() {
    float side = abs(vUv.y - 0.5) * 2.0;
    float edge = fwidth(side);
    float wire = 1.0 - smoothstep(core - edge, core + edge, side);
    float halo = pow(1.0 - side, 2.2) * 0.6;
    float reached = 1.0 - smoothstep(head - 0.03, head, vUv.x);
    float beat = pow(0.5 + 0.5 * cos((vUv.x * 2.0 - phase) * 6.28318), 6.0);
    float tip = exp(-pow((vUv.x - head + 0.03) * 18.0, 2.0)) * step(head, 1.02);
    float light = max(wire, halo * (0.55 + 0.45 * beat));
    float hot = wire * clamp(0.45 * beat + tip, 0.0, 0.8) * 0.75;
    gl_FragColor = vec4(mix(color, vec3(1.0), hot), 1.0);
    #include <colorspace_fragment>
    gl_FragColor *= light * reached;
  }
`;

const glowShader = /* glsl */ `
  uniform vec3 color;
  uniform float level;
  varying vec2 vUv;
  void main() {
    float reach = max(0.0, 1.0 - length(vUv - 0.5) * 2.0);
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
    gl_FragColor *= level * pow(reach, 1.9) * 0.72;
  }
`;

/** Light as premultiplied colour. Plain additive light turns every voice yellow or white over the green board. */
function glowing(fragmentShader: string, uniforms: ShaderMaterial["uniforms"]): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    premultipliedAlpha: true,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

export interface SignalPart {
  color: ColorRepresentation;
  pin: BufferGeometry;
  pinAt: Vec2;
  path: readonly Vec2[];
}

/** One voice of the chip: its pin and the copper trace that leaves it. */
export class Signal {
  readonly object = new Group();
  readonly #trace: ShaderMaterial;
  readonly #pin: MeshStandardMaterial;
  readonly #pinGlow: ShaderMaterial;
  readonly #padGlow: ShaderMaterial;

  constructor({ color, pin, pinAt, path }: SignalPart) {
    const light = new Color(color);
    const width = 0.13;

    this.#trace = glowing(traceShader, {
      color: { value: light },
      head: { value: 0 },
      phase: { value: 0 },
      core: { value: 0.016 / width },
    });
    this.#pin = new MeshStandardMaterial({ color: "#c9c6bd", metalness: 1, roughness: 0.3, emissive: light });
    this.#pinGlow = glowing(glowShader, { color: { value: light }, level: { value: 0 } });
    this.#padGlow = glowing(glowShader, { color: { value: light }, level: { value: 0 } });

    const trace = new Mesh(ribbon(path, width), this.#trace);
    trace.position.z = 0.004;

    const pinMesh = new Mesh(pin, this.#pin);
    pinMesh.castShadow = true;

    const pinGlow = new Mesh(sheet(0.3, 0.3), this.#pinGlow);
    pinGlow.position.set(...pinAt, 0.085);

    const [padX, padY] = path[path.length - 1];
    const padGlow = new Mesh(sheet(0.24, 0.24), this.#padGlow);
    padGlow.position.set(padX, padY, 0.012);

    this.object.add(trace, pinMesh, pinGlow, padGlow);
  }

  /** `reached` 0..1 is how far the light has run along the trace, `level` 0..1 how bright the pin is. */
  set(reached: number, level: number, seconds: number): void {
    this.#trace.uniforms.head.value = reached * 1.06;
    this.#trace.uniforms.phase.value = seconds * 1.1;
    this.#pin.emissiveIntensity = level * 0.9;
    this.#pin.color.set("#c9c6bd").multiplyScalar(1 - level * 0.85);
    this.#pinGlow.uniforms.level.value = level;
    this.#padGlow.uniforms.level.value = Math.max(0, reached - 0.9) * 9;
  }
}
