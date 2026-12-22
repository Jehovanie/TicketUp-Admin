import {
  ISaveBlockPayload,
  ISaveElementPayload,
  IVenueBackground,
  IVenueBlock,
  IVenueElement,
  IVenueLayout,
  StagePosition,
  VenueBlockType,
  VenueElementKind,
  VenueShape,
} from '@/app/_core/model';
import { Box, Frame, outlinePoints, Point, seatPoints, Size, toPath } from './venue-editor.geometry';

/** Côté d'une case du plan (`gridX` / `gridY` = 1), en unités de dessin. */
export const CELL = 160;
export const SNAP_STEP = 20;
export const ROTATION_STEP = 15;
export const BACKGROUND_KEY = 'background';
export const MAX_ELEMENTS = 200;

const NAME_MAX_LENGTH = 100;
const CAPACITY_MAX = 2_147_483_647;
const GRID_LIMIT = 1000;
/** La diagonale d'un bloc de taille automatique tient dans une case. */
const MAX_DIAGONAL = CELL * 0.95;
const MIN_SIDE = 28;
const DEFAULT_SIZE: Size = { width: 112, height: 72 };

export const ELEMENT_KINDS: {
  value: VenueElementKind;
  label: string;
  icon: string;
  size: Size;
  classes: string;
  textClasses: string;
}[] = [
  { value: 'stage', label: 'Scène', icon: 'theater_comedy', size: { width: 320, height: 60 }, classes: 'fill-primary stroke-primary', textClasses: 'fill-white' },
  { value: 'entrance', label: 'Entrée', icon: 'login', size: { width: 80, height: 40 }, classes: 'fill-secondary-50 stroke-secondary-500', textClasses: 'fill-gray-900' },
  { value: 'exit', label: 'Sortie', icon: 'logout', size: { width: 80, height: 40 }, classes: 'fill-secondary-50 stroke-secondary-500', textClasses: 'fill-gray-900' },
  { value: 'bar', label: 'Bar', icon: 'local_bar', size: { width: 100, height: 40 }, classes: 'fill-gray-100 stroke-gray-400', textClasses: 'fill-gray-900' },
  { value: 'toilets', label: 'Toilettes', icon: 'wc', size: { width: 80, height: 60 }, classes: 'fill-gray-100 stroke-gray-400', textClasses: 'fill-gray-900' },
  { value: 'wall', label: 'Mur', icon: 'horizontal_rule', size: { width: 160, height: 10 }, classes: 'fill-gray-500 stroke-gray-500', textClasses: 'fill-gray-900' },
  { value: 'text', label: 'Texte', icon: 'title', size: { width: 120, height: 40 }, classes: 'fill-transparent stroke-transparent', textClasses: 'fill-gray-900' },
];

/** Bloc en cours d'édition. `id` à `null` tant qu'il n'est pas enregistré. */
export interface DraftBlock {
  key: string;
  id: number | null;
  levelId: number;
  name: string;
  type: VenueBlockType;
  /** Saisie, pour un espace debout seulement. */
  capacity: number | null;
  x: number;
  y: number;
  /** `null` : taille déduite des rangées. */
  width: number | null;
  height: number | null;
  shape: VenueShape;
  points: [number, number][] | null;
  arcAngle: number | null;
  rotation: number;
  /** Version de l'API : rangées et sièges, que l'éditeur ne modifie pas. */
  source: IVenueBlock | null;
}

export type DraftElement = Omit<IVenueElement, 'id'> & { key: string; id: number | null };
export type BackgroundPlacement = Pick<IVenueBackground, 'x' | 'y' | 'width' | 'height' | 'opacity'>;

/** Tout ce que l'éditeur modifie : une étape d'annulation est un plan complet. */
export interface DraftPlan {
  blocks: DraftBlock[];
  elements: DraftElement[];
  background: BackgroundPlacement | null;
}

export type ItemChanges = Partial<DraftBlock> | Partial<DraftElement> | Partial<BackgroundPlacement>;

export function toPlacement(background: IVenueBackground | null): BackgroundPlacement | null {
  if (!background) {
    return null;
  }
  const { x, y, width, height, opacity } = background;
  return { x, y, width, height, opacity };
}

export function toDraftPlan(layout: IVenueLayout): DraftPlan {
  return {
    blocks: layout.levels.flatMap((level) => level.blocks).map((block) => ({
      key: `block-${block.id}`,
      id: block.id,
      levelId: block.levelId,
      name: block.name,
      type: block.type,
      capacity: block.type === 'standing' ? block.capacity : null,
      x: block.x ?? block.gridX * CELL,
      y: block.y ?? block.gridY * CELL,
      width: block.width,
      height: block.height,
      shape: block.shape,
      points: block.points,
      arcAngle: block.arcAngle,
      rotation: block.rotation,
      source: block,
    })),
    elements: layout.elements.map((element) => ({ ...element, key: `element-${element.id}` })),
    background: toPlacement(layout.background),
  };
}

export function toBlockPayload(block: DraftBlock): ISaveBlockPayload {
  const cell = (value: number) =>
    Math.max(-GRID_LIMIT, Math.min(GRID_LIMIT, Math.round(value / CELL))) + 0;
  const payload: ISaveBlockPayload = {
    id: block.id,
    levelId: block.levelId,
    name: block.name.trim(),
    type: block.type,
    // Le plan simplifié de la fiche range toujours les blocs par case.
    gridX: cell(block.x),
    gridY: cell(block.y),
    x: block.x,
    y: block.y,
    width: block.width,
    height: block.height,
    shape: block.shape,
    rotation: block.rotation,
  };
  // L'API refuse ces champs quand ils ne correspondent pas au type ou à la forme.
  if (block.type === 'standing' && block.capacity !== null) payload.capacity = block.capacity;
  if (block.shape === 'polygon' && block.points) payload.points = block.points;
  if (block.shape === 'arc' && block.arcAngle !== null) payload.arcAngle = block.arcAngle;
  return payload;
}

export function toElementPayload(element: DraftElement): ISaveElementPayload {
  const { id, levelId, kind, label, x, y, width, height, rotation } = element;
  return { id, levelId, kind, label: label?.trim() || null, x, y, width, height, rotation };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Blocs nouveaux ou différents de leur version enregistrée. */
export function changedBlocks(plan: DraftPlan, saved: DraftPlan): DraftBlock[] {
  const previous = new Map(saved.blocks.map((block) => [block.key, block]));
  return plan.blocks.filter((block) => {
    const before = previous.get(block.key);
    return !before || !same(toBlockPayload(block), toBlockPayload(before));
  });
}

export const elementsChanged = (plan: DraftPlan, saved: DraftPlan) =>
  !same(plan.elements.map(toElementPayload), saved.elements.map(toElementPayload));

export const backgroundChanged = (plan: DraftPlan, saved: DraftPlan) =>
  !same(plan.background, saved.background);

export const isSamePlan = (a: DraftPlan, b: DraftPlan) =>
  a.blocks.length === b.blocks.length &&
  changedBlocks(a, b).length === 0 &&
  !elementsChanged(a, b) &&
  !backgroundChanged(a, b);

export function applyChanges(plan: DraftPlan, key: string, changes: ItemChanges): DraftPlan {
  const patch = <T extends { key: string }>(items: T[]) =>
    items.map((item) => (item.key === key ? { ...item, ...(changes as Partial<T>) } : item));
  return key === BACKGROUND_KEY
    ? { ...plan, background: plan.background && { ...plan.background, ...(changes as Partial<BackgroundPlacement>) } }
    : { ...plan, blocks: patch(plan.blocks), elements: patch(plan.elements) };
}

/** Erreurs par élément, avec les règles de l'API (nom unique dans son niveau, casse ignorée). */
export function validatePlan({ blocks, elements }: DraftPlan): Map<string, string> {
  const errors = new Map<string, string>();
  const nameKey = (block: DraftBlock) => `${block.levelId}:${block.name.trim().toLowerCase()}`;
  const counts = new Map<string, number>();
  blocks.forEach((block) => counts.set(nameKey(block), (counts.get(nameKey(block)) ?? 0) + 1));

  for (const block of blocks) {
    const length = block.name.trim().length;
    if (length === 0 || length > NAME_MAX_LENGTH) {
      errors.set(block.key, `Le nom est obligatoire (${NAME_MAX_LENGTH} caractères maximum).`);
    } else if ((counts.get(nameKey(block)) ?? 0) > 1) {
      errors.set(block.key, 'Un autre bloc de ce niveau porte déjà ce nom.');
    } else if (
      block.type === 'standing' &&
      !(Number.isInteger(block.capacity) && block.capacity! > 0 && block.capacity! <= CAPACITY_MAX)
    ) {
      errors.set(block.key, 'Indiquez une capacité entière supérieure à 0.');
    }
  }
  for (const element of elements) {
    if (element.kind === 'text' && !element.label?.trim()) {
      errors.set(element.key, 'Un texte ne peut pas être vide.');
    }
  }
  return errors;
}

const seatCounts = (block: DraftBlock): number[] =>
  block.type === 'seated' ? (block.source?.rows ?? []).map((row) => row.seats.length) : [];

/** Écart entre deux sièges des blocs de taille automatique, commun pour garder les proportions. */
export function seatPitch(blocks: DraftBlock[]): number {
  return blocks.reduce((pitch, block) => {
    const rows = seatCounts(block);
    return rows.length > 0
      ? Math.min(pitch, MAX_DIAGONAL / Math.hypot(Math.max(...rows), rows.length))
      : pitch;
  }, 8);
}

export function blockFrame(block: DraftBlock, pitch: number): Frame {
  const rows = seatCounts(block);
  const auto =
    rows.length > 0
      ? {
          width: Math.max(MIN_SIDE, Math.round(Math.max(...rows) * pitch)),
          height: Math.max(MIN_SIDE, Math.round(rows.length * pitch)),
        }
      : DEFAULT_SIZE;
  return {
    x: block.x,
    y: block.y,
    width: block.width ?? auto.width,
    height: block.height ?? auto.height,
    rotation: block.rotation,
  };
}

export interface BlockDrawing {
  path: string;
  /** Un tracé de points par état : bien plus léger qu'un élément SVG par siège. */
  activeSeats: string;
  inactiveSeats: string;
  seatSize: number;
}

export function drawBlock(block: DraftBlock, size: Size): BlockDrawing {
  const rows = block.type === 'seated' ? block.source?.rows ?? [] : [];
  const counts = seatCounts(block);
  const seats = { active: '', inactive: '' };
  seatPoints(block, size, counts).forEach((points, r) =>
    points.forEach(({ x, y }, s) => {
      seats[rows[r].seats[s].active ? 'active' : 'inactive'] += `M${x.toFixed(2)} ${y.toFixed(2)}h0`;
    })
  );
  return {
    path: toPath(outlinePoints(block, size)),
    activeSeats: seats.active,
    inactiveSeats: seats.inactive,
    seatSize: rows.length > 0 ? Math.min(size.width / Math.max(1, ...counts), size.height / rows.length) * 0.75 : 0,
  };
}

/** Scène déduite de `stagePosition`, tant qu'aucune scène n'est dessinée. */
export function stageBox(blocks: Box, position: StagePosition | null): Box | null {
  const thickness = 40;
  const gap = 24;
  switch (position) {
    case 'top':
      return { x: blocks.x, y: blocks.y - gap - thickness, width: blocks.width, height: thickness };
    case 'bottom':
      return { x: blocks.x, y: blocks.y + blocks.height + gap, width: blocks.width, height: thickness };
    case 'left':
      return { x: blocks.x - gap - thickness, y: blocks.y, width: thickness, height: blocks.height };
    case 'right':
      return { x: blocks.x + blocks.width + gap, y: blocks.y, width: thickness, height: blocks.height };
    case 'center':
      return {
        x: blocks.x + blocks.width / 2 - CELL / 2,
        y: blocks.y + blocks.height / 2 - thickness / 2,
        width: CELL,
        height: thickness,
      };
    default:
      return null;
  }
}

/** Emplacement dégagé le plus proche de `wanted`, cherché dans les quatre directions. */
export function freeSpot(items: Point[], wanted: Point): Point {
  const isFree = (spot: Point) =>
    items.every((item) => Math.hypot(item.x - spot.x, item.y - spot.y) >= CELL * 0.75);
  for (let distance = 0; distance <= items.length * CELL; distance += CELL) {
    for (const [dx, dy] of [[distance, 0], [-distance, 0], [0, distance], [0, -distance]]) {
      const spot = { x: wanted.x + dx, y: wanted.y + dy };
      if (isFree(spot)) {
        return spot;
      }
    }
  }
  return wanted;
}

/** Premier nom « Bloc N » libre dans le niveau. */
export function freeName(blocks: DraftBlock[], levelId: number, prefix: string): string {
  const taken = new Set(
    blocks.filter((block) => block.levelId === levelId).map((block) => block.name.trim().toLowerCase())
  );
  let n = 1;
  while (taken.has(`${prefix} ${n}`.toLowerCase())) {
    n++;
  }
  return `${prefix} ${n}`;
}

/** Rattache les erreurs de l'API (« blocks[2].name ») aux éléments envoyés. */
export function locateErrors(
  errors: { path?: string | null; message: string }[],
  blocks: DraftBlock[],
  elements: DraftElement[]
): Map<string, string> {
  const located = new Map<string, string>();
  for (const { path, message } of errors) {
    const match = /^(blocks|elements)\[(\d+)\]/.exec(path ?? '');
    const item = match && (match[1] === 'blocks' ? blocks : elements)[Number(match[2])];
    if (item) {
      located.set(item.key, message);
    }
  }
  return located;
}
