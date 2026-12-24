import {
  type BufferGeometry,
  Color,
  type ColorRepresentation,
  Euler,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  type Texture,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { sheet, type Vec3 } from "./geometry";

const FINISHES = {
  matte: { roughness: 0.62, metalness: 0 },
  satin: { roughness: 0.42, metalness: 0 },
  gloss: { roughness: 0.18, metalness: 0 },
  rubber: { roughness: 0.9, metalness: 0 },
  metal: { roughness: 0.32, metalness: 1 },
} as const;

export type Finish = keyof typeof FINISHES;

const ORIGIN: Vec3 = [0, 0, 0];

/** Collects parts and merges them into one mesh per finish, so hundreds of parts cost a handful of draw calls. */
export class PartBin {
  readonly #parts = new Map<Finish, BufferGeometry[]>();
  readonly #meshes: Mesh[] = [];

  add(finish: Finish, color: ColorRepresentation, geometry: BufferGeometry, at = ORIGIN, turn = ORIGIN): void {
    const flat = geometry.index === null ? geometry : geometry.toNonIndexed();
    const { r, g, b } = new Color(color);
    const colors = new Float32Array(flat.getAttribute("position").count * 3);

    for (let index = 0; index < colors.length; index += 3) {
      colors[index] = r;
      colors[index + 1] = g;
      colors[index + 2] = b;
    }

    flat.setAttribute("color", new Float32BufferAttribute(colors, 3));
    flat.applyMatrix4(
      new Matrix4().compose(
        new Vector3(...at),
        new Quaternion().setFromEuler(new Euler(...turn)),
        new Vector3(1, 1, 1),
      ),
    );

    const parts = this.#parts.get(finish) ?? [];
    parts.push(flat);
    this.#parts.set(finish, parts);
  }

  /** A part that needs a material of its own: a screen, a pane of glass. */
  addMesh(mesh: Mesh, at = ORIGIN, turn = ORIGIN): void {
    mesh.position.set(...at);
    mesh.rotation.set(...turn);
    this.#meshes.push(mesh);
  }

  /** Ink on a surface: a transparent texture laid on top of it. */
  print(texture: Texture, width: number, height: number, at: Vec3, turn = ORIGIN): void {
    const material = new MeshStandardMaterial({
      map: texture,
      transparent: true,
      roughness: 0.6,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.addMesh(new Mesh(sheet(width, height), material), at, turn);
  }

  build(): Group {
    const group = new Group();

    for (const [finish, geometries] of this.#parts) {
      const material = new MeshStandardMaterial({ ...FINISHES[finish], vertexColors: true });
      const mesh = new Mesh(mergeGeometries(geometries), material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    this.#meshes.forEach((mesh) => group.add(mesh));

    return group;
  }
}
