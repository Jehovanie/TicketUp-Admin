import { VenueShape } from '@/app/_core/model';

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
/** Rectangle droit, repéré par son coin haut gauche. */
export type Box = Point & Size;
/** Rectangle tourné, repéré par son centre (convention de l'API). */
export type Frame = Box & { rotation: number };
export type Outline = { shape: VenueShape; points: [number, number][] | null; arcAngle: number | null };

/** Bornes de l'API, en unités de dessin. */
export const POSITION_LIMIT = 160_000;
export const SIZE_LIMITS = { min: 10, max: 20_000 };
export const POLYGON_LIMITS = { min: 3, max: 50 };

/** Rayon intérieur d'un arc, l'extérieur valant 1. */
const ARC_INNER_RADIUS = 0.5;
const ARC_STEPS = 32;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
// `+ 0` évite un `-0`, différent de `0` pour certaines comparaisons.
export const snapTo = (value: number, step: number) => Math.round(value / step) * step + 0;
export const clampPosition = (value: number) => clamp(value, -POSITION_LIMIT, POSITION_LIMIT);
const clampSize = (value: number) => clamp(Math.round(value), SIZE_LIMITS.min, SIZE_LIMITS.max);

export function rotate({ x, y }: Point, degrees: number): Point {
  const angle = (degrees * Math.PI) / 180;
  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
}

export const toLocal = (frame: Frame, point: Point): Point =>
  rotate({ x: point.x - frame.x, y: point.y - frame.y }, -frame.rotation);

export function toWorld(frame: Frame, local: Point): Point {
  const turned = rotate(local, frame.rotation);
  return { x: frame.x + turned.x, y: frame.y + turned.y };
}

export const normalizeAngle = (degrees: number) => ((degrees % 360) + 360) % 360;

/** Angle de 0 à 359° entre le haut et la direction `center` → `pointer`. */
export function angleTo(center: Point, pointer: Point, step: number): number {
  const degrees = (Math.atan2(pointer.x - center.x, center.y - pointer.y) * 180) / Math.PI;
  return normalizeAngle(snapTo(degrees, step));
}

/**
 * Redimensionne en tirant une poignée (`hx`, `hy` valent −1, 0 ou 1) : le côté
 * opposé reste en place, même si l'élément est tourné.
 */
export function resizeFrame(
  frame: Frame,
  [hx, hy]: [number, number],
  pointer: Point,
  { step, keepRatio }: { step: number; keepRatio: boolean }
): Box {
  const local = toLocal(frame, pointer);
  const anchor = { x: (-hx * frame.width) / 2, y: (-hy * frame.height) / 2 };
  let width = hx === 0 ? frame.width : clampSize(snapTo(hx * (local.x - anchor.x), step));
  let height = hy === 0 ? frame.height : clampSize(snapTo(hy * (local.y - anchor.y), step));

  if (keepRatio) {
    const scale = Math.max(width / frame.width, height / frame.height);
    width = clampSize(frame.width * scale);
    height = clampSize(frame.height * scale);
  }
  const center = toWorld(frame, { x: anchor.x + (hx * width) / 2, y: anchor.y + (hy * height) / 2 });
  return { x: clampPosition(Math.round(center.x)), y: clampPosition(Math.round(center.y)), width, height };
}

/** Rectangle droit qui contient l'élément tourné. */
export function frameBox(frame: Frame): Box {
  const angle = (frame.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  const width = frame.width * cos + frame.height * sin;
  const height = frame.width * sin + frame.height * cos;
  return { x: frame.x - width / 2, y: frame.y - height / 2, width, height };
}

export function unionBox(boxes: Box[]): Box | null {
  if (boxes.length === 0) {
    return null;
  }
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}

/** Point d'un arc ouvert vers le haut, centre de courbure à l'origine. */
const onArc = (radius: number, angle: number): Point => ({
  x: radius * Math.sin(angle),
  y: radius * Math.cos(angle),
});

/** Contour de l'arc unité, et passage de ce contour au cadre de l'élément. */
function arcGeometry(arcAngle: number, size: Size) {
  const half = (arcAngle * Math.PI) / 360;
  const angles = Array.from({ length: ARC_STEPS + 1 }, (_, i) => -half + (2 * half * i) / ARC_STEPS);
  const contour = [
    ...angles.map((angle) => onArc(1, angle)),
    ...angles.reverse().map((angle) => onArc(ARC_INNER_RADIUS, angle)),
  ];
  const box = unionBox(contour.map((point) => ({ ...point, width: 0, height: 0 })))!;
  const fit = (point: Point): Point => ({
    x: ((point.x - box.x) / box.width - 0.5) * size.width,
    y: ((point.y - box.y) / box.height - 0.5) * size.height,
  });
  return { half, contour, fit };
}

/** Sommets du contour, centrés sur l'origine et avant rotation. */
export function outlinePoints({ shape, points, arcAngle }: Outline, size: Size): Point[] {
  if (shape === 'polygon' && points) {
    return points.map(([x, y]) => ({ x: (x / 1000 - 0.5) * size.width, y: (y / 1000 - 0.5) * size.height }));
  }
  if (shape === 'arc') {
    const { contour, fit } = arcGeometry(arcAngle ?? 90, size);
    return contour.map(fit);
  }
  const [x, y] = [size.width / 2, size.height / 2];
  return [{ x: -x, y: -y }, { x, y: -y }, { x, y }, { x: -x, y }];
}

export const toPath = (points: Point[]) =>
  `M${points.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;

/** Cadre et sommets relatifs (0 à 1000) d'un polygone donné par ses sommets locaux. */
export function polygonFrame(
  origin: Point & { rotation: number },
  local: Point[]
): Box & { points: [number, number][] } {
  const box = unionBox(local.map((point) => ({ ...point, width: 0, height: 0 })))!;
  const width = clampSize(box.width);
  const height = clampSize(box.height);
  const center = toWorld({ ...origin, width, height }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  const relative = (value: number, start: number, length: number) =>
    length === 0 ? 500 : clamp(Math.round(((value - start) / length) * 1000), 0, 1000);
  return {
    x: clampPosition(Math.round(center.x)),
    y: clampPosition(Math.round(center.y)),
    width,
    height,
    points: local.map(({ x, y }) => [relative(x, box.x, box.width), relative(y, box.y, box.height)]),
  };
}

/**
 * Position des sièges, rangée par rangée, avant rotation. La première rangée
 * est en haut, côté scène. `rows` donne le nombre de sièges de chaque rangée.
 */
export function seatPoints(outline: Outline, size: Size, rows: number[]): Point[][] {
  const columns = Math.max(1, ...rows);

  if (outline.shape === 'arc') {
    const { half, fit } = arcGeometry(outline.arcAngle ?? 90, size);
    return rows.map((count, r) => {
      const radius = ARC_INNER_RADIUS + ((1 - ARC_INNER_RADIUS) * (r + 0.5)) / rows.length;
      return Array.from({ length: count }, (_, s) => fit(onArc(radius, -half + (2 * half * (s + 0.5)) / count)));
    });
  }

  const contour = outline.shape === 'polygon' ? outlinePoints(outline, size) : null;
  return rows.map((count, r) => {
    const y = ((r + 0.5) / rows.length - 0.5) * size.height;
    // Dans un polygone, la rangée occupe la largeur disponible à sa hauteur.
    const [left, right] = contour
      ? spanAt(contour, y)
      : [(-count / columns / 2) * size.width, (count / columns / 2) * size.width];
    return Array.from({ length: count }, (_, s) => ({ x: left + ((right - left) * (s + 0.5)) / count, y }));
  });
}

function spanAt(contour: Point[], y: number): [number, number] {
  const crossings = contour.flatMap((a, i) => {
    const b = contour[(i + 1) % contour.length];
    return a.y > y !== b.y > y ? [a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)] : [];
  });
  return crossings.length > 0 ? [Math.min(...crossings), Math.max(...crossings)] : [0, 0];
}
