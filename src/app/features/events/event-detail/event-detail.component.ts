import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { NotificationService } from '../../../_shared/services/notification.service';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { IEvent } from '../../../_core/model/event.interface';
import {
  IEventStatusDetail,
  IEventStatusTicket,
} from '../../../_core/model/event-status.interface';
import { ICategory } from '../../../_core/model/category.interface';
import { ILocation } from '../../../_core/model/location.interface';
import { IOrganizer } from '../../../_core/model/organizer.interface';
import { ITicketType } from '../../../_core/model/ticket-type.interface';
import { AuthService } from '../../../_core/services/auth/auth.service';
import { OrganizerService } from '../../../_core/services/organizer/organizer.service';
import { IMyOrganizations } from '../../../_core/model';
import { ConfirmService } from '../../../_shared/services/confirm.service';
import { EventsService } from '../../../_core/services/events/events.service';
import { LoadingComponent } from '../../../_shared/components/loading/loading.component';
import { EventDetailHeaderComponent } from './components/event-detail-header/event-detail-header.component';
import { EventDetailStatsComponent } from './components/event-detail-stats/event-detail-stats.component';
import { EventDetailInfoComponent } from './components/event-detail-info/event-detail-info.component';
import { EventDetailMetadataComponent } from './components/event-detail-metadata/event-detail-metadata.component';
import { EventDetailOrganizerComponent } from './components/event-detail-organizer/event-detail-organizer.component';
import { EventDetailTicketTypesComponent } from './components/event-detail-ticket-types/event-detail-ticket-types.component';

@Component({
  selector: 'app-event-detail',
  standalone: true,
  imports: [
    CommonModule,
    MatIconModule,
    MatButtonModule,
    LoadingComponent,
    EventDetailHeaderComponent,
    EventDetailStatsComponent,
    EventDetailInfoComponent,
    EventDetailMetadataComponent,
    EventDetailOrganizerComponent,
    EventDetailTicketTypesComponent
  ],
  templateUrl: './event-detail.component.html',
  styleUrls: ['./event-detail.component.css']
})
export class EventDetailComponent implements OnInit, OnDestroy {
  public eventID!: string;
  public event: IEvent | null = null;
  public isLoading = true;
  public isDeleting = false;
  public isPublishing = false;
  /** Mes organisations et mon rôle dans chacune : décide qui peut publier. */
  private myOrganizations: IMyOrganizations | null = null;
  public error: string | null = null;
  
  // État des statistiques
  public eventStats: IEventStatusTicket | null = null;
  public isLoadingStats = false;
  
  // Données typées
  public category: ICategory | null = null;
  public location: ILocation | null = null;
  public organizer: IOrganizer | null = null;
  public ticketTypes: ITicketType[] = [];
  
  // Gestion des images
  public currentImageIndex = 0;
  
  private destroy$ = new Subject<void>();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private eventsService: EventsService,
    private notification: NotificationService,
    private auth: AuthService,
    private organizerService: OrganizerService,
    private confirm: ConfirmService
  ) {}

  /**
   * Seuls le responsable et les administrateurs de l'organisation de
   * l'événement peuvent publier (`ORGANIZER_EDIT`) ; le super administrateur,
   * sans appartenance, a tous les droits. Le masquage n'est qu'un confort :
   * l'API refuse de toute façon un appel non autorisé.
   */
  get canPublish(): boolean {
    if (this.auth.isSuperAdmin()) return true;
    const organizerId =
      this.event?.organizer && typeof this.event.organizer === 'object'
        ? this.event.organizer.id
        : undefined;
    const role = this.myOrganizations?.items.find((o) => o.id === organizerId)?.role;
    return role === 'owner' || role === 'admin';
  }

  publishEvent(): void {
    if (!this.event || this.isPublishing) return;

    this.confirm
      .ask({
        title: 'Publier cet événement ?',
        message: 'Il sera visible par le public dès maintenant.',
        confirmLabel: 'Publier',
        icon: 'publish',
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe((ok) => {
        if (ok) this.doPublish();
      });
  }

  private doPublish(): void {
    this.isPublishing = true;
    this.eventsService.publishEvent(this.eventID)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          // On n'attend pas l'écho de l'API : le seul changement est le statut.
          this.event = { ...this.event!, status: true };
          this.isPublishing = false;
          this.notification.success('Événement publié', 'Publication');
        },
        error: (err) => {
          console.error('Erreur lors de la publication:', err);
          this.isPublishing = false;
          this.notification.error(
            err?.error?.message ?? "Impossible de publier l'événement.",
            'Échec de la publication'
          );
        },
      });
  }

  ngOnInit(): void {
    this.route.params
      .pipe(takeUntil(this.destroy$))
      .subscribe(params => {
        this.eventID = params['eventID'];
        if (this.eventID) {
          this.loadMyOrganizations();
          this.loadEventDetails();
          this.loadEventStats();
        }
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Échec sans gravité : sans rôle connu, le bouton « Publier » reste simplement masqué. */
  private loadMyOrganizations(): void {
    this.organizerService.getMyOrganizations()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (organizations) => (this.myOrganizations = organizations),
        error: (err) => console.error('Erreur lors du chargement des organisations:', err),
      });
  }

  /**
   * Charge les détails de l'événement
   */
  loadEventDetails(): void {
    this.isLoading = true;
    this.error = null;

    this.eventsService.getEvent(this.eventID)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (event: IEvent) => {
          this.event = event;
          this.processEventData(event);
          this.isLoading = false;
        },
        error: (err) => {
          console.error('Erreur lors du chargement de l\'événement:', err);
          this.error = 'Impossible de charger les détails de l\'événement.';
          this.isLoading = false;
          this.showNotification('Erreur lors du chargement de l\'événement', 'error');
        }
      });
  }

  /**
   * Charge les statistiques de l'événement
   */
  loadEventStats(): void {
    this.isLoadingStats = true;
    
    this.eventsService.getDetailStatusEvent(this.eventID)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (stats: IEventStatusDetail) => {
          this.eventStats = stats.statusTicket;
          this.isLoadingStats = false;
        },
        error: (err) => {
          console.error('Erreur lors du chargement des statistiques:', err);
          this.isLoadingStats = false;
        }
      });
  }

  /**
   * Traite les données de l'événement pour extraire les relations
   */
  private processEventData(event: IEvent): void {
    // Extraire la catégorie
    if (event.category && typeof event.category === 'object') {
      this.category = event.category as ICategory;
    }

    // Extraire la localisation
    if (event.location) {
      this.location = event.location;
    }

    // Extraire l'organisateur
    if (event.organizer && typeof event.organizer === 'object') {
      this.organizer = event.organizer as IOrganizer;
    }

    // Extraire les types de tickets
    if (event.ticket_type && Array.isArray(event.ticket_type)) {
      this.ticketTypes = event.ticket_type;
    }
  }

  /**
   * Navigation vers la page d'édition
   */
  editEvent(): void {
    // Filet de sécurité : le bouton est déjà inactif pour un événement terminé.
    if (this.event && new Date(this.event.endAt) < new Date()) return;
    this.router.navigate(['/events', this.eventID, 'edit']);
  }

  /**
   * Supprime l'événement
   */
  deleteEvent(): void {
    this.confirm
      .ask({
        title: 'Supprimer cet événement ?',
        message: 'Cette action est définitive : l\'événement et ses types de billets seront supprimés.',
        confirmLabel: 'Supprimer',
        tone: 'danger',
        icon: 'delete_outline',
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe((ok) => {
        if (ok) this.doDelete();
      });
  }

  private doDelete(): void {
    this.isDeleting = true;

    this.eventsService.deleteEvent(this.eventID)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.showNotification('Événement supprimé avec succès', 'success');
          this.router.navigate(['/events']);
        },
        error: (err) => {
          console.error('Erreur lors de la suppression:', err);
          this.showNotification('Erreur lors de la suppression de l\'événement', 'error');
          this.isDeleting = false;
        }
      });
  }

  /**
   * Duplique l'événement
   */
  duplicateEvent(): void {
    if (!this.event) return;

    const duplicatedEvent: any = {
      ...this.event,
      title: `${this.event.title} (Copie)`,
    };

    // Supprimer les propriétés générées automatiquement
    delete duplicatedEvent.id;
    delete duplicatedEvent['@id'];
    delete duplicatedEvent['@type'];
    delete duplicatedEvent.createdAt;
    delete duplicatedEvent.updatedAt;

    this.eventsService.createEvent(duplicatedEvent)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (newEvent: IEvent | null) => {
          this.showNotification('Événement dupliqué avec succès', 'success');
          // Sans id renvoyé, on retombe sur la liste plutôt que sur `/events/undefined`.
          this.router.navigate(newEvent?.id ? ['/events', newEvent.id] : ['/events']);
        },
        error: (err: any) => {
          console.error('Erreur lors de la duplication:', err);
          this.showNotification('Erreur lors de la duplication de l\'événement', 'error');
        }
      });
  }

  /**
   * Navigue vers les statistiques des tickets
   */
  viewTicketStats(): void {
    this.router.navigate(['/events', this.eventID, 'ticket-state']);
  }

  /**
   * Gère la navigation entre les images
   */
  previousImage(): void {
    const count = this.event?.images?.length ?? 0;
    if (count > 0) {
      this.currentImageIndex = (this.currentImageIndex - 1 + count) % count;
    }
  }

  nextImage(): void {
    const count = this.event?.images?.length ?? 0;
    if (count > 0) {
      this.currentImageIndex = (this.currentImageIndex + 1) % count;
    }
  }

  selectImage(index: number): void {
    const count = this.event?.images?.length ?? 0;
    if (index >= 0 && index < count) {
      this.currentImageIndex = index;
    }
  }

  /**
   * Calcule le nombre total de tickets disponibles
   */
  getTotalTickets(): number {
    if (this.ticketTypes.length > 0) {
      return this.ticketTypes.reduce((sum, type) => sum + type.quantite_max, 0);
    }
    return 0;
  }

  /**
   * Calcule le revenu potentiel total
   */
  getTotalRevenue(): number {
    if (this.ticketTypes.length > 0) {
      return this.ticketTypes.reduce((sum, type) => sum + (type.prix * type.quantite_max), 0);
    }
    return 0;
  }

  /**
   * Obtient le nombre de types de tickets
   */
  getTicketTypesCount(): number {
    return this.ticketTypes.length;
  }

  /**
   * Rafraîchit les données
   */
  refresh(): void {
    this.loadEventDetails();
    this.loadEventStats();
  }

  /**
   * Affiche une notification
   */
  private showNotification(message: string, type: 'success' | 'error'): void {
    if (type === 'success') {
      this.notification.success(message);
    } else {
      this.notification.error(message);
    }
  }

  /**
   * Retourne au listing
   */
  goBack(): void {
    this.router.navigate(['/events']);
  }
}
