import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, OnDestroy, OnInit, signal, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { filter, Observable, of, Subject, switchMap, takeUntil, tap } from 'rxjs';

import { IVenueBlock, IVenueLayout, IVenueLevel, IVenueSeat } from '@/app/_core/model';
import { AuthService } from '@/app/_core/services/auth/auth.service';
import { LocationService } from '@/app/_core/services/location/location.service';
import { LoadingComponent } from '@/app/_shared/components/loading/loading.component';
import { ConfirmService } from '@/app/_shared/services/confirm.service';
import { NotificationService } from '@/app/_shared/services/notification.service';
import { BlockFormComponent } from './components/block-form/block-form.component';
import { BlockSeatsComponent } from './components/block-seats/block-seats.component';
import { LevelFormComponent } from './components/level-form/level-form.component';
import { LocationInfoFormComponent } from './components/location-info-form/location-info-form.component';
import { VenueEditorComponent } from './components/venue-editor/venue-editor.component';
import { VenuePlanComponent } from './components/venue-plan/venue-plan.component';
import { layoutErrorMessage, replaceSeat } from './venue-layout.utils';

/**
 * Fiche d'un lieu et de son plan. Lecture ouverte à tous, modification réservée
 * au responsable des lieux (`AuthService.canManageLocations`).
 */
@Component({
  selector: 'app-location-detail',
  imports: [
    CommonModule,
    RouterLink,
    MatIconModule,
    LoadingComponent,
    LocationInfoFormComponent,
    LevelFormComponent,
    BlockFormComponent,
    BlockSeatsComponent,
    VenuePlanComponent,
    VenueEditorComponent,
  ],
  templateUrl: './location-detail.component.html',
  host: { class: 'block h-full' },
  styles: ``,
})
export class LocationDetailComponent implements OnInit, OnDestroy {
  readonly layout = signal<IVenueLayout | null>(null);
  readonly isLoading = signal(true);
  readonly error = signal<string | null>(null);
  readonly isDeleting = signal(false);

  readonly isEditingInfo = signal(false);
  /** L'éditeur remplace les autres sections : deux saisies du même bloc se contrediraient. */
  readonly isEditingPlan = signal(false);
  private readonly editor = viewChild(VenueEditorComponent);
  /** Formulaire ouvert ; `level` / `block` à `null` pour une création. */
  readonly levelForm = signal<{ level: IVenueLevel | null } | null>(null);
  readonly blockForm = signal<{ levelId: number; block: IVenueBlock | null } | null>(null);
  readonly selectedBlockId = signal<number | null>(null);

  readonly blocks = computed(() => this.layout()?.levels.flatMap((level) => level.blocks) ?? []);
  readonly hasPlan = computed(() => this.blocks().length > 0);
  readonly selectedBlock = computed(
    () => this.blocks().find((block) => block.id === this.selectedBlockId()) ?? null
  );
  /** Première ligne libre sous les blocs existants. */
  readonly nextGridY = computed(() =>
    this.hasPlan() ? Math.min(1000, Math.max(...this.blocks().map((block) => block.gridY)) + 1) : 0
  );

  locationId = 0;
  private readonly destroy$ = new Subject<void>();

  constructor(
    private route: ActivatedRoute,
    private locationService: LocationService,
    private auth: AuthService,
    private confirm: ConfirmService,
    private notification: NotificationService
  ) {}

  get canEdit(): boolean {
    return this.auth.canManageLocations();
  }

  ngOnInit(): void {
    this.locationId = Number(this.route.snapshot.paramMap.get('locationId'));
    this.loadLayout();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  loadLayout(): void {
    // Après une modification, le plan reste affiché pendant sa relecture.
    this.isLoading.set(this.layout() === null);
    this.error.set(null);

    this.locationService
      .getLayout(this.locationId)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (layout) => {
          this.layout.set(layout);
          this.isLoading.set(false);
        },
        error: (error: HttpErrorResponse) => {
          this.isLoading.set(false);
          this.layout.set(null);
          this.error.set(error.status === 404 ? "Ce lieu n'existe pas." : 'Impossible de charger ce lieu.');
        },
      });
  }

  openEditor(): void {
    this.isEditingInfo.set(false);
    this.levelForm.set(null);
    this.blockForm.set(null);
    this.isEditingPlan.set(true);
  }

  /** Appelée par la route avant de quitter la page (`canDeactivate`). */
  confirmLeave(): Observable<boolean> {
    return this.editor()?.confirmDiscard() ?? of(true);
  }

  onSaved(): void {
    this.isEditingInfo.set(false);
    this.levelForm.set(null);
    this.blockForm.set(null);
    this.notification.success('Les modifications sont enregistrées.', 'Lieu mis à jour');
    this.loadLayout();
  }

  onSeatChanged(blockId: number, seat: IVenueSeat): void {
    this.layout.update((layout) => layout && replaceSeat(layout, blockId, seat));
  }

  deleteLevel(level: IVenueLevel): void {
    this.confirmDelete(
      `Supprimer le niveau « ${level.name} » ?`,
      'Ses blocs, ses rangées et ses sièges seront supprimés définitivement.',
      () => this.locationService.deleteLevel(level.id)
    );
  }

  deleteBlock(block: IVenueBlock): void {
    this.confirmDelete(
      `Supprimer le bloc « ${block.name} » ?`,
      'Ses rangées et ses sièges seront supprimés définitivement.',
      () => this.locationService.deleteBlock(block.id)
    );
  }

  private confirmDelete(title: string, message: string, request: () => Observable<null>): void {
    this.confirm
      .ask({ title, message, confirmLabel: 'Supprimer', tone: 'danger' })
      .pipe(
        filter((confirmed) => confirmed),
        tap(() => this.isDeleting.set(true)),
        switchMap(request),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: () => {
          this.isDeleting.set(false);
          // Un formulaire ouvert peut porter sur l'élément supprimé.
          this.levelForm.set(null);
          this.blockForm.set(null);
          this.loadLayout();
        },
        error: (error: HttpErrorResponse) => {
          this.isDeleting.set(false);
          this.notification.error(layoutErrorMessage(error), 'Suppression impossible');
        },
      });
  }
}
