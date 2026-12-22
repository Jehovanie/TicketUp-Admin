import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, OnDestroy, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { Subject, takeUntil } from 'rxjs';

import { ILocation } from '@/app/_core/model';
import { LocationService } from '@/app/_core/services/location/location.service';
import { BtnLoadingComponent } from '@/app/_shared/components/btn-loading/btn-loading.component';
import { NotificationService } from '@/app/_shared/services/notification.service';

/** Bornes de l'API (`CreateLocationController`). */
const NAME_MAX_LENGTH = 100;
const SIZE_MAX = 2_147_483_647;

/**
 * Création d'un lieu, sur la page « Lieux » comme dans le formulaire d'événement.
 *
 * Pas de balise `<form>` : le composant est aussi affiché à l'intérieur de celui
 * de l'événement, et HTML interdit d'imbriquer deux formulaires.
 */
@Component({
  selector: 'app-location-form',
  imports: [CommonModule, MatIconModule, BtnLoadingComponent],
  templateUrl: './location-form.component.html',
  host: { class: 'block' },
  styles: ``,
})
export class LocationFormComponent implements OnDestroy {
  readonly created = output<ILocation>();
  readonly cancelled = output<void>();

  readonly nameMaxLength = NAME_MAX_LENGTH;

  readonly name = signal('');
  /** Valeur brute de l'input, convertie à l'envoi. */
  readonly size = signal('');

  readonly submitted = signal(false);
  readonly isSubmitting = signal(false);
  readonly submitError = signal<string | null>(null);

  readonly isValidName = computed(() => {
    const value = this.name().trim();
    return value.length > 0 && value.length <= NAME_MAX_LENGTH;
  });

  readonly isValidSize = computed(() => {
    const value = Number(this.size());
    return Number.isInteger(value) && value > 0 && value <= SIZE_MAX;
  });

  private readonly destroy$ = new Subject<void>();

  constructor(
    private locationService: LocationService,
    private notification: NotificationService
  ) {}

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Entrée valide ce formulaire, jamais celui de l'événement qui l'entoure. */
  onEnter(event: Event): void {
    event.preventDefault();
    this.submit();
  }

  submit(): void {
    if (this.isSubmitting()) {
      return;
    }
    this.submitted.set(true);
    this.submitError.set(null);

    if (!this.isValidName() || !this.isValidSize()) {
      return;
    }

    this.isSubmitting.set(true);

    this.locationService
      .createLocation({ name: this.name().trim(), size: Number(this.size()) })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (location) => {
          this.isSubmitting.set(false);
          this.notification.success(`« ${location.name} » est enregistré.`, 'Lieu créé');
          this.created.emit(location);
        },
        error: (error: HttpErrorResponse) => {
          this.isSubmitting.set(false);
          this.submitError.set(this.errorMessage(error));
        },
      });
  }

  private errorMessage(error: HttpErrorResponse): string {
    // Les messages 403 et 409 de l'API s'adressent à un développeur
    // (réponse non enveloppée, « location.id ») : on les reformule.
    if (error.status === 403) {
      return "Vous n'avez pas le droit de créer un lieu. Adressez-vous au responsable des lieux de la plateforme.";
    }
    if (error.status === 409) {
      return `Un lieu nommé « ${this.name().trim()} » existe déjà : utilisez celui de la liste.`;
    }
    const message = (error.error as { message?: unknown } | null)?.message;
    return error.status === 400 && typeof message === 'string' && message.trim() !== ''
      ? message
      : 'Impossible de créer le lieu. Réessayez.';
  }
}
