import { environment } from '../../../environements/environement';
import { IEvent } from '../../model';

/**
 * URL affichable d'une image : `environment.imageBaseUrl` + `path`.
 *
 * L'API ne renvoie qu'un chemin sans hôte, car l'adresse de MinIO dépend du
 * client (navigateur sur la machine, téléphone sur le réseau local…).
 */
export function imageUrl(path: string, baseUrl: string = environment.imageBaseUrl): string {
  return `${baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/** Copie de l'événement dont chaque image porte son `url` complète. */
export function withImageUrls<T extends IEvent | null>(event: T): T {
  if (!event?.images?.length) {
    return event;
  }
  return {
    ...event,
    images: event.images.map((image) => ({ ...image, url: imageUrl(image.path) })),
  };
}
