export interface ILocation {
  id: string;
  name: string;
  size: number;
  address?: string | null;
  city?: string | null;
}

/** Corps de `POST /locations` : les deux champs sont obligatoires. */
export interface ICreateLocationPayload {
  /** 100 caractères au plus, unique (casse ignorée). */
  name: string;
  /** Capacité, entier strictement positif. */
  size: number;
}
