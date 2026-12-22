import { Injectable } from '@angular/core';
import { AppService } from '../AppService';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environements/environement';
import {
  IApiResponse,
  ICreateLocationPayload,
  IGenerateRowsPayload,
  ILocation,
  ILocationDetail,
  ISaveLayoutPayload,
  IUpdateLocationPayload,
  IVenueBackground,
  IVenueBlock,
  IVenueBlockPayload,
  IVenueLayout,
  IVenueLevel,
  IVenueLevelPayload,
  IVenueSeat,
} from '../../model';
import { map, Observable } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class LocationService extends AppService {
  constructor(httpClient: HttpClient) {
    super(httpClient, environment.apiUrl);
  }

  /** Liste complète, toutes pages confondues (l'API plafonne à 30 par page). */
  getAllLocations(): Observable<ILocation[]> {
    return this.getAllPages<ILocation>('/locations');
  }

  /**
   * Crée un lieu, partagé par toutes les organisations. Réservé au responsable
   * des lieux et au super administrateur (`AuthService.canManageLocations`).
   * Contrairement au `GET`, la réponse est enveloppée.
   */
  createLocation(payload: ICreateLocationPayload): Observable<ILocation> {
    return this.post<IApiResponse<ILocation>>('/locations', payload).pipe(
      map((response) => response.data)
    );
  }

  updateLocation(id: number, payload: IUpdateLocationPayload): Observable<ILocationDetail> {
    return this.unwrap(this.patch<IApiResponse<ILocationDetail>>(`/locations/${id}`, payload));
  }

  // ------------------------------------------------------- Plan de la salle

  /** Le lieu et tout son plan, sièges compris (plusieurs milliers possibles). */
  getLayout(id: number): Observable<IVenueLayout> {
    return this.unwrap(this.get<IApiResponse<IVenueLayout>>(`/locations/${id}/layout`));
  }

  /** Enregistre tout le dessin ; `409` si le plan a changé depuis sa lecture. */
  saveLayout(id: number, payload: ISaveLayoutPayload): Observable<IVenueLayout> {
    return this.unwrap(this.put<IApiResponse<IVenueLayout>>(`/locations/${id}/layout`, payload));
  }

  /** Remplace l'image à décalquer (mêmes règles que les images d'événement). */
  uploadBackground(id: number, image: File): Observable<IVenueBackground> {
    const form = new FormData();
    form.append('image', image, image.name);
    return this.unwrap(this.postForm<IApiResponse<IVenueBackground>>(`/locations/${id}/background`, form));
  }

  deleteBackground(id: number): Observable<null> {
    return this.unwrap(this.remove<IApiResponse<null>>(`/locations/${id}/background`));
  }

  backgroundUrl(background: IVenueBackground): string {
    return `${this.baseUrl}${background.path}`;
  }

  createLevel(locationId: number, payload: IVenueLevelPayload): Observable<IVenueLevel> {
    return this.unwrap(this.post<IApiResponse<IVenueLevel>>(`/locations/${locationId}/levels`, payload));
  }

  updateLevel(id: number, payload: IVenueLevelPayload): Observable<IVenueLevel> {
    return this.unwrap(this.patch<IApiResponse<IVenueLevel>>(`/levels/${id}`, payload));
  }

  /** Supprime aussi les blocs, rangées et sièges du niveau. */
  deleteLevel(id: number): Observable<null> {
    return this.unwrap(this.remove<IApiResponse<null>>(`/levels/${id}`));
  }

  createBlock(levelId: number, payload: IVenueBlockPayload): Observable<IVenueBlock> {
    return this.unwrap(this.post<IApiResponse<IVenueBlock>>(`/levels/${levelId}/blocks`, payload));
  }

  updateBlock(id: number, payload: IVenueBlockPayload): Observable<IVenueBlock> {
    return this.unwrap(this.patch<IApiResponse<IVenueBlock>>(`/blocks/${id}`, payload));
  }

  deleteBlock(id: number): Observable<null> {
    return this.unwrap(this.remove<IApiResponse<null>>(`/blocks/${id}`));
  }

  /** Tout ou rien : un libellé de rangée déjà pris fait refuser l'ensemble (`409`). */
  generateRows(blockId: number, payload: IGenerateRowsPayload): Observable<IVenueBlock> {
    return this.unwrap(this.post<IApiResponse<IVenueBlock>>(`/blocks/${blockId}/rows/generate`, payload));
  }

  deleteRow(id: number): Observable<null> {
    return this.unwrap(this.remove<IApiResponse<null>>(`/rows/${id}`));
  }

  updateSeat(id: number, changes: Partial<Pick<IVenueSeat, 'kind' | 'active'>>): Observable<IVenueSeat> {
    return this.unwrap(this.patch<IApiResponse<IVenueSeat>>(`/seats/${id}`, changes));
  }

  private unwrap<T>(response$: Observable<IApiResponse<T>>): Observable<T> {
    return response$.pipe(map((response) => response.data));
  }
}
