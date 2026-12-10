/**
 * Image d'un événement (table `event_image` côté API), triée par `position`.
 *
 * L'API renvoie `path` **sans hôte** (`/<bucket>/events/…`) ; `url` est
 * calculée par `EventsService` : `environment.imageBaseUrl` + `path`. Les
 * images d'événement sont publiques en lecture : pas d'expiration.
 *
 * L'API ne renvoie jamais l'original envoyé, mais une **version WebP
 * optimisée**, adaptée à l'écran :
 * - listes (`/events`, `/events/me`, …) : au plus une image, l'image
 *   principale, en `thumbnail` (150 × 150, recadrée) ;
 * - détail (`GET /events/{id}`) : toutes les images, en `medium` (≤ 800 × 800).
 */
export type EventImageVariant = 'thumbnail' | 'medium' | 'large';

export interface IEventImage {
  id: number;
  /** 0 = image principale. */
  position: number;
  /** Version renvoyée : `thumbnail` dans les listes, `medium` dans le détail. */
  variant: EventImageVariant;
  /** Chemin public renvoyé par l'API, sans hôte : `/<bucket>/events/42/…-affiche/thumbnail.webp`. */
  path: string;
  /** Calculée côté client (`EventsService`) : `environment.imageBaseUrl` + `path`. */
  url: string;
  /** Dimensions réelles de la version, en pixels. */
  width: number;
  height: number;
  /** Nom du fichier envoyé (texte alternatif). */
  originalName: string;
}

/** Règles d'envoi, identiques à celles de l'API (BR-EVT-09). */
export const EVENT_IMAGE_RULES = {
  maxCount: 3,
  maxSizeBytes: 5 * 1024 * 1024,
  acceptedTypes: ['image/jpeg', 'image/png', 'image/webp'] as readonly string[],
  /** Valeur de l'attribut `accept` d'un `<input type="file">`. */
  accept: 'image/jpeg,image/png,image/webp',
} as const;
