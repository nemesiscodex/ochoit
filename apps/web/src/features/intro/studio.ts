import {
  BackSide,
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  SpotLight,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { sheet, type Vec3 } from "./geometry";
import { canvasTexture } from "./print";

/** Three softboxes in a dim room. It is only ever seen in reflections. */
export function createReflections(renderer: WebGLRenderer): WebGLRenderTarget {
  const room = new Scene();
  const box = new BoxGeometry();
  const panel = (color: string, brightness: number, at: Vec3, size: Vec3, side: MeshBasicMaterial["side"] = BackSide) => {
    const material = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(brightness), side });
    const mesh = new Mesh(box, material);
    mesh.position.set(...at);
    mesh.scale.set(...size);
    room.add(mesh);
    return material;
  };
  const materials = [
    panel("#8d8a99", 0.32, [0, 2, 0], [20, 12, 20]),
    panel("#fff4e2", 9, [-4, 7.4, 3], [6, 0.2, 4]),
    panel("#ffffff", 3.2, [-9, 3, 4], [0.2, 5, 5]),
    panel("#bcd0ff", 5, [7, 4, -8], [6, 4, 0.2]),
    panel("#ffffff", 1.6, [3, 4, 9.6], [9, 3, 0.2]),
  ];
  const generator = new PMREMGenerator(renderer);
  const reflections = generator.fromScene(room, 0.035);

  generator.dispose();
  box.dispose();
  materials.forEach((material) => material.dispose());

  return reflections;
}

/** `reach` is the size of the console, corner to corner. */
export function createLights(reach: number, height: number): Group {
  const lights = new Group();

  // Close enough that the light falls off across the shell, which keeps the big flat faces from looking flat.
  const place = new Vector3(-0.42, 0.78, 0.6).normalize().multiplyScalar(reach * 1.9);
  const key = new SpotLight("#fff1dc", 2 * place.lengthSq(), 0, Math.atan(1 / 1.5), 0.7);
  key.position.copy(place);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 4;
  key.shadow.normalBias = 0.05;
  key.shadow.bias = -0.0006;
  key.shadow.camera.near = reach * 0.4;
  key.shadow.camera.far = reach * 4;

  const rim = new DirectionalLight("#b9ccff", 1.2);
  rim.position.set(3.6, 2.6, -4.2);

  key.target.position.y = height * 0.4;
  lights.add(key, key.target, rim);

  return lights;
}

const floorShader = {
  vertexShader: /* glsl */ `
    varying vec2 vPlace;
    void main() {
      vPlace = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 lit;
    uniform vec3 dark;
    uniform float reach;
    varying vec2 vPlace;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      float away = length(vPlace * vec2(0.8, 1.0) + vec2(0.0, 0.2)) / reach;
      gl_FragColor = vec4(mix(dark, lit, exp(-away * away * 2.2)), 1.0);
      #include <colorspace_fragment>
      gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
    }
  `,
};

/** The studio floor: a pool of light, the key light's shadow and the soft contact shadow under the console. */
export function createFloor(colors: { lit: string; dark: string }, size: Vec3): Record<"pool" | "cast" | "contact", Mesh> {
  const reach = Math.hypot(...size) * 1.7;
  const pool = new Mesh(
    sheet(60, 60),
    new ShaderMaterial({
      ...floorShader,
      uniforms: {
        lit: { value: new Color(colors.lit) },
        dark: { value: new Color(colors.dark) },
        reach: { value: reach },
      },
      depthWrite: false,
      toneMapped: false,
    }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.renderOrder = -3;

  const cast = new Mesh(sheet(20, 20), new ShadowMaterial({ opacity: 0.42, depthWrite: false }));
  cast.rotation.x = -Math.PI / 2;
  cast.receiveShadow = true;
  cast.renderOrder = -2;

  const margin = 0.45;
  const width = size[0] + margin * 2;
  const depth = size[2] + margin * 2;
  const blob = canvasTexture(512, Math.round((512 * depth) / width), (context, w, h) => {
    const scale = w / width;
    const inset = (margin + 0.06) * scale;
    // Two passes: a tight dark line where the console touches the floor, and a wide falloff.
    for (const [blur, alpha] of [[0.34, 0.75], [0.1, 0.8]]) {
      context.shadowColor = `rgb(0 0 0 / ${alpha})`;
      context.shadowBlur = blur * scale;
      context.shadowOffsetX = w * 2;
      context.fillStyle = "#000";
      context.fillRect(inset - w * 2, inset, w - inset * 2, h - inset * 2);
    }
  });
  const contact = new Mesh(
    sheet(width, depth),
    new MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, toneMapped: false }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.renderOrder = -1;

  return { pool, cast, contact };
}
