import { ILocation } from './location.interface';

export type StagePosition = 'top' | 'bottom' | 'left' | 'right' | 'center';
/** `seated` : rangées et sièges numérotés ; `standing` : espace libre, une simple capacité. */
export type VenueBlockType = 'seated' | 'standing';
/** Caractéristique physique du siège, sans rapport avec un tarif. */
export type SeatKind = 'standard' | 'wheelchair' | 'folding' | 'restricted_view';

export type VenueShape = 'rectangle' | 'arc' | 'polygon';
export type VenueElementKind = 'stage' | 'entrance' | 'exit' | 'bar' | 'toilets' | 'wall' | 'text';

export interface IVenueSeat {
  id: number;
  number: number;
  label: string;
  position: number;
  kind: SeatKind;
  /** `false` : siège condamné, visible sur le plan mais hors capacité. */
  active: boolean;
}

export interface IVenueRow {
  id: number;
  label: string;
  position: number;
  seats: IVenueSeat[];
}

export interface IVenueBlock {
  id: number;
  levelId: number;
  name: string;
  type: VenueBlockType;
  /** Sièges actifs, ou capacité saisie pour un espace libre. */
  capacity: number;
  gridX: number;
  gridY: number;
  /** Centre du bloc, en unités de dessin (160 par case) ; `null` : déduit de `gridX` / `gridY`. */
  x: number | null;
  y: number | null;
  /** `null` : taille déduite des rangées. */
  width: number | null;
  height: number | null;
  shape: VenueShape;
  /** Sommets d'un polygone, de 0 à 1000 dans le cadre du bloc. */
  points: [number, number][] | null;
  /** Ouverture d'un arc, en degrés. */
  arcAngle: number | null;
  rotation: number;
  rowCount: number;
  seatCount: number;
  rows: IVenueRow[];
}

export interface IVenueLevel {
  id: number;
  name: string;
  position: number;
  capacity: number;
  blocks: IVenueBlock[];
}

/** Informations générales, telles que renvoyées par `POST` / `PATCH /locations`. */
export interface ILocationDetail extends ILocation {
  latitude: number | null;
  longitude: number | null;
  description: string | null;
  stagePosition: StagePosition | null;
  createdAt: string;
  updatedAt: string;
}

/** `GET /locations/{id}/layout` : le lieu et tout son plan. */
export interface IVenueLayout extends ILocationDetail {
  capacity: number;
  levels: IVenueLevel[];
  elements: IVenueElement[];
  background: IVenueBackground | null;
  /** Augmente à chaque écriture du plan ; à renvoyer dans `PUT /layout`. */
  version: number;
}

/** Décor sans places, sans effet sur la capacité. `x` / `y` : centre. */
export interface IVenueElement {
  id: number;
  /** `null` : commun à tous les niveaux. */
  levelId: number | null;
  kind: VenueElementKind;
  label: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

/** Photo ou plan à décalquer. */
export interface IVenueBackground {
  /** Relatif à `environment.apiUrl`. */
  path: string;
  imageWidth: number;
  imageHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** De 0 à 100. */
  opacity: number;
}

export type ISaveBlockPayload = Pick<
  IVenueBlock,
  'levelId' | 'name' | 'type' | 'gridX' | 'gridY' | 'x' | 'y' | 'width' | 'height' | 'shape' | 'rotation'
> & {
  id: number | null;
  capacity?: number;
  points?: [number, number][];
  arcAngle?: number;
};

export type ISaveElementPayload = Omit<IVenueElement, 'id'> & { id: number | null };

/** `PUT /locations/{id}/layout` : tout ou rien. */
export interface ISaveLayoutPayload {
  version: number;
  /** Blocs créés ou modifiés seulement ; un bloc absent n'est jamais supprimé. */
  blocks: ISaveBlockPayload[];
  /** Liste **complète** (un absent est supprimé) ; clé absente : décor inchangé. */
  elements?: ISaveElementPayload[];
  background?: Pick<IVenueBackground, 'x' | 'y' | 'width' | 'height' | 'opacity'>;
}

/** Champs absents = inchangés ; `null` efface un champ facultatif. */
export interface IUpdateLocationPayload {
  name?: string;
  /** Refusé (`409`) dès que le lieu a un bloc : la capacité est alors calculée. */
  size?: number;
  address?: string | null;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  description?: string | null;
  stagePosition?: StagePosition | null;
}

export interface IVenueLevelPayload {
  name: string;
  /** Ordre d'affichage ; à la suite des autres si absent. */
  position?: number;
}

export interface IVenueBlockPayload {
  name: string;
  type: VenueBlockType;
  /** Obligatoire pour `standing`, interdite pour `seated`. */
  capacity?: number;
  gridX: number;
  gridY: number;
  /** `null` : revient à la position de la case. */
  x?: null;
  y?: null;
  rotation: number;
}

export interface IGenerateRowsPayload {
  rows: string[];
  seatsPerRow: number;
  startNumber: number;
}
