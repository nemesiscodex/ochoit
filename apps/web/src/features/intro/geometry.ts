import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Path,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];

/** One radius for all corners, or radii in the order top left, top right, bottom right, bottom left. */
export type Corners = number | readonly [number, number, number, number];

function traceRoundedRect(path: Path, [cx, cy]: Vec2, width: number, height: number, corners: Corners): void {
  const [tl, tr, br, bl] = typeof corners === "number" ? [corners, corners, corners, corners] : corners;
  const left = cx - width / 2;
  const right = cx + width / 2;
  const top = cy + height / 2;
  const bottom = cy - height / 2;

  path.moveTo(left + bl, bottom);
  path.lineTo(right - br, bottom);
  path.absarc(right - br, bottom + br, br, -Math.PI / 2, 0, false);
  path.lineTo(right, top - tr);
  path.absarc(right - tr, top - tr, tr, 0, Math.PI / 2, false);
  path.lineTo(left + tl, top);
  path.absarc(left + tl, top - tl, tl, Math.PI / 2, Math.PI, false);
  path.lineTo(left, bottom + bl);
  path.absarc(left + bl, bottom + bl, bl, Math.PI, Math.PI * 1.5, false);
}

export function roundedRect(width: number, height: number, corners: Corners): Shape {
  const shape = new Shape();
  traceRoundedRect(shape, [0, 0], width, height, corners);
  return shape;
}

export function rectHole(center: Vec2, width: number, height: number, corners: Corners): Path {
  const path = new Path();
  traceRoundedRect(path, center, width, height, corners);
  return path;
}

export function circleHole([x, y]: Vec2, radius: number): Path {
  const path = new Path();
  path.absarc(x, y, radius, 0, Math.PI * 2, false);
  return path;
}

function traceSlot(path: Shape, [x, y]: Vec2, length: number, width: number, angle: number): void {
  const reach = (length - width) / 2;
  const dx = Math.cos(angle) * reach;
  const dy = Math.sin(angle) * reach;
  path.absarc(x + dx, y + dy, width / 2, angle - Math.PI / 2, angle + Math.PI / 2, false);
  path.absarc(x - dx, y - dy, width / 2, angle + Math.PI / 2, angle + Math.PI * 1.5, false);
  path.closePath();
}

/** A capsule, `length` long including its round ends. */
export function slotShape(center: Vec2, length: number, width: number, angle: number): Shape {
  const shape = new Shape();
  traceSlot(shape, center, length, width, angle);
  return shape;
}

export function crossShape(span: number, arm: number, radius: number): Shape {
  const outer = span / 2;
  const inner = arm / 2;
  const corners: Vec2[] = [
    [inner, -outer], [inner, -inner], [outer, -inner], [outer, inner], [inner, inner], [inner, outer],
    [-inner, outer], [-inner, inner], [-outer, inner], [-outer, -inner], [-inner, -inner], [-inner, -outer],
  ];
  const shape = new Shape();

  corners.forEach(([x, y], index) => {
    const [px, py] = corners[(index + corners.length - 1) % corners.length];
    const [nx, ny] = corners[(index + 1) % corners.length];
    const isInside = Math.abs(x) === inner && Math.abs(y) === inner;
    const r = isInside ? radius * 0.4 : radius;
    const startX = x + Math.sign(px - x) * r;
    const startY = y + Math.sign(py - y) * r;

    if (index === 0) {
      shape.moveTo(startX, startY);
    } else {
      shape.lineTo(startX, startY);
    }

    shape.quadraticCurveTo(x, y, x + Math.sign(nx - x) * r, y + Math.sign(ny - y) * r);
  });
  shape.closePath();

  return shape;
}

/** Extrudes a shape to `depth` along +z, centred on z = 0. The bevel stays inside the outline. */
export function extrude(shape: Shape, depth: number, bevel: number, curveSegments = 10): BufferGeometry {
  const geometry = new ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: 3,
    curveSegments,
  });
  geometry.translate(0, 0, bevel - depth / 2);
  // Smooths the outline's curves (at most 9 degrees a step) and keeps the bevel (15 degrees and up) crisp.
  return toCreasedNormals(geometry, 0.2);
}

export function block(width: number, height: number, depth: number, radius = 0): BufferGeometry {
  return radius > 0
    ? new RoundedBoxGeometry(width, height, depth, 3, radius)
    : new BoxGeometry(width, height, depth);
}

/** A cylinder standing along +z. */
export function rod(radius: number, depth: number, segments = 24, topRadius = radius): BufferGeometry {
  return new CylinderGeometry(topRadius, radius, depth, segments).rotateX(Math.PI / 2);
}

export function sheet(width: number, height: number): BufferGeometry {
  return new PlaneGeometry(width, height);
}

/** A flat shape whose texture coordinates run 0..1 over `width` by `height`, centred on the origin. */
export function flatShape(shape: Shape, width: number, height: number): BufferGeometry {
  const geometry = new ShapeGeometry(shape, 16);
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");

  for (let index = 0; index < position.count; index += 1) {
    uv.setXY(index, position.getX(index) / width + 0.5, position.getY(index) / height + 0.5);
  }

  return geometry;
}

/** Scales x and z by a factor that runs linearly from `bottom` at y = 0 to 1 at y = `height`. */
export function taper(geometry: BufferGeometry, height: number, bottom: number): BufferGeometry {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const slope = (1 - bottom) / height;

  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const z = position.getZ(index);
    const scale = bottom + position.getY(index) * slope;
    const nx = normal.getX(index) / scale;
    const nz = normal.getZ(index) / scale;
    const ny = normal.getY(index) - (nx * x + nz * z) * slope;
    const length = Math.hypot(nx, ny, nz);

    position.setXYZ(index, x * scale, position.getY(index), z * scale);
    normal.setXYZ(index, nx / length, ny / length, nz / length);
  }

  return geometry;
}

function direction([ax, ay]: Vec2, [bx, by]: Vec2): Vec2 {
  const length = Math.hypot(bx - ax, by - ay);
  return [(bx - ax) / length, (by - ay) / length];
}

/** Shifts a polyline sideways by `distance`, keeping its corners mitred. */
export function offsetPath(points: readonly Vec2[], distance: number): Vec2[] {
  const last = points.length - 1;

  return points.map((point, index) => {
    const into = index === 0 ? direction(points[0], points[1]) : direction(points[index - 1], point);
    const out = index === last ? into : direction(point, points[index + 1]);
    const mx = -(into[1] + out[1]);
    const my = into[0] + out[0];
    const reach = (2 * distance) / (mx * mx + my * my);

    return [point[0] + mx * reach, point[1] + my * reach];
  });
}

/** A flat strip along a polyline. Its uv holds the share of the way travelled (0..1) and the side (0..1). */
export function ribbon(points: readonly Vec2[], width: number): BufferGeometry {
  const left = offsetPath(points, width / 2);
  const right = offsetPath(points, -width / 2);
  const travelled = [0];

  for (let index = 1; index < points.length; index += 1) {
    const [ax, ay] = points[index - 1];
    const [bx, by] = points[index];
    travelled.push(travelled[index - 1] + Math.hypot(bx - ax, by - ay));
  }

  const total = travelled[travelled.length - 1];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const push = ([x, y]: Vec2, u: number, v: number) => {
    positions.push(x, y, 0);
    normals.push(0, 0, 1);
    uvs.push(u, v);
  };

  for (let index = 1; index < points.length; index += 1) {
    const from = travelled[index - 1] / total;
    const to = travelled[index] / total;
    push(right[index - 1], from, 0);
    push(right[index], to, 0);
    push(left[index], to, 1);
    push(right[index - 1], from, 0);
    push(left[index], to, 1);
    push(left[index - 1], from, 1);
  }

  const strip = new BufferGeometry();
  strip.setAttribute("position", new Float32BufferAttribute(positions, 3));
  strip.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  strip.setAttribute("uv", new Float32BufferAttribute(uvs, 2));

  return strip;
}
