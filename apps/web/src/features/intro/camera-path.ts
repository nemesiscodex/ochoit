import { MathUtils, type PerspectiveCamera, Vector3 } from "three";

/** Where the camera stands at one moment: `from` points from the target to the camera. */
export interface Shot {
  at: number;
  target: Vector3;
  from: Vector3;
  up: Vector3;
  distance: number;
}

function tangents(fov: number, aspect: number): { x: number; y: number } {
  const y = Math.tan(MathUtils.degToRad(fov) / 2);
  return { x: y * aspect, y };
}

/**
 * Centres `points` in the frame and backs off until they take up `fill` of it, whichever way the screen is turned.
 * `lift` moves them up by that share of half the frame.
 */
export function frame(
  camera: PerspectiveCamera,
  points: readonly Vector3[],
  from: Vector3,
  up: Vector3,
  fill: number,
  lift = 0,
): Pick<Shot, "target" | "from" | "up" | "distance"> {
  const towards = from.clone().normalize();
  const right = new Vector3().crossVectors(up, towards).normalize();
  const above = new Vector3().crossVectors(towards, right);
  const { x: tanX, y: tanY } = tangents(camera.fov, camera.aspect);
  const target = new Vector3();
  points.forEach((point) => target.addScaledVector(point, 1 / points.length));
  let distance = 1;

  // The near side of the box looks bigger than the far side, so centring takes a few steps.
  for (let step = 0; step < 6; step += 1) {
    const local = points.map((point) => {
      const offset = point.clone().sub(target);
      return { x: offset.dot(right), y: offset.dot(above), z: offset.dot(towards) };
    });
    distance = Math.max(
      ...local.map(({ x, y, z }) => z + Math.max(Math.abs(x) / (tanX * fill), Math.abs(y) / (tanY * fill))),
    );
    const across = local.map(({ x, z }) => x / (distance - z));
    const along = local.map(({ y, z }) => y / (distance - z));
    target.addScaledVector(right, ((Math.min(...across) + Math.max(...across)) / 2) * distance);
    target.addScaledVector(above, ((Math.min(...along) + Math.max(...along)) / 2) * distance);
  }

  target.addScaledVector(above, -lift * tanY * distance);

  return { target, from: towards, up, distance };
}

/** The distance at which a `width` by `height` face, seen head on, covers the whole frame. */
export function coverDistance(camera: PerspectiveCamera, width: number, height: number): number {
  const { x, y } = tangents(camera.fov, camera.aspect);
  return Math.min(width / 2 / x, height / 2 / y);
}

function toNumbers({ target, from, up, distance }: Shot): number[] {
  // The logarithm makes a dive feel even: each second halves the distance instead of eating a fixed length.
  return [...target.toArray(), ...from.toArray(), ...up.toArray(), Math.log(distance)];
}

/** Flies through the shots on one smooth curve, so the camera never stops between them. */
export function createCameraPath(shots: readonly Shot[]): (camera: PerspectiveCamera, seconds: number) => void {
  const keys = shots.map((shot) => ({ at: shot.at, values: toNumbers(shot) }));
  const slopes = keys.map((_, index) => {
    const before = keys[Math.max(0, index - 1)];
    const after = keys[Math.min(keys.length - 1, index + 1)];
    return after.values.map((value, part) => (value - before.values[part]) / (after.at - before.at));
  });
  const target = new Vector3();
  const from = new Vector3();

  return (camera, seconds) => {
    const time = MathUtils.clamp(seconds, keys[0].at, keys[keys.length - 1].at);
    const next = Math.max(1, keys.findIndex(({ at }) => at >= time));
    const a = keys[next - 1];
    const b = keys[next];
    const span = b.at - a.at;
    const t = (time - a.at) / span;
    const t2 = t * t;
    const t3 = t2 * t;
    const values = a.values.map(
      (value, part) =>
        value * (2 * t3 - 3 * t2 + 1) +
        slopes[next - 1][part] * span * (t3 - 2 * t2 + t) +
        b.values[part] * (3 * t2 - 2 * t3) +
        slopes[next][part] * span * (t3 - t2),
    );
    const distance = Math.exp(values[9]);

    target.fromArray(values, 0);
    from.fromArray(values, 3).normalize();
    camera.up.fromArray(values, 6).normalize();
    camera.position.copy(target).addScaledVector(from, distance);
    camera.lookAt(target);
    camera.near = distance * 0.08;
    camera.far = distance + 30;
    camera.updateProjectionMatrix();
  };
}
