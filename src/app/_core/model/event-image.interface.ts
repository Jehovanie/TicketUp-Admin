/**
 * Image d'un événement (table `event_image` côté API), triée par `position`.
 *
 * L'API renvoie `path` **sans hôte** (`/<bucket>/events/…`) ; `url` est
 * calculée par `EventsService` : `environment.imageBaseUrl` + `path`. Les
 * images d'événement sont publiques en lecture : pas d'expiration.
 *
 * Le détail (`GET /events/{id}`) renvoie toutes les images ; les listes
 * (`/events`, `/events/me`, …) au plus une, l'image principale.
 */
export interface IEventImage {
  id: number;
  /** 0 = image principale. */
  position: number;
  /** Clé de l'objet dans le stockage S3, ex. `events/42/…-affiche.jpg`. */
  key: string;
  /** Chemin public renvoyé par l'API, sans hôte : `/<bucket>/events/42/…-affiche.jpg`. */
  path: string;
  /** Calculée côté client (`EventsService`) : `environment.imageBaseUrl` + `path`. */
  url: string;
  originalName: string;
  mimeType: string;
  /** Taille en octets. */
  size: number;
}

/** Règles d'envoi, identiques à celles de l'API (BR-EVT-09). */
export const EVENT_IMAGE_RULES = {
  maxCount: 3,
  maxSizeBytes: 5 * 1024 * 1024,
  acceptedTypes: ['image/jpeg', 'image/png', 'image/webp'] as readonly string[],
  /** Valeur de l'attribut `accept` d'un `<input type="file">`. */
  accept: 'image/jpeg,image/png,image/webp',
} as const;
