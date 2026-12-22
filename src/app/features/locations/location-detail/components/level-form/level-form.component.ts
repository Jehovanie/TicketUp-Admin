import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, input, OnChanges, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subject, takeUntil } from 'rxjs';

import { IVenueLevel, IVenueLevelPayload } from '@/app/_core/model';
import { LocationService } from '@/app/_core/services/location/location.service';
import { BtnLoadingComponent } from '@/app/_shared/components/btn-loading/btn-loading.component';
import { isIntBetween, layoutErrorMessage } from '../../venue-layout.utils';

/** Création d'un niveau, ou modification si `level` est fourni. */
@Component({
  selector: 'app-level-form',
  imports: [CommonModule, FormsModule, BtnLoadingComponent],
  templateUrl: './level-form.component.html',
  styles: ``,
})
export class LevelFormComponent implements OnChanges, OnDestroy {
  readonly locationId = input.required<number>();
  readonly level = input<IVenueLevel | null>(null);

  readonly saved = output<void>();
  readonly cancelled = output<void>();

  readonly name = signal('');
  readonly position = signal('');

  readonly submitted = signal(false);
  readonly isSubmitting = signal(false);
  readonly submitError = signal<string | null>(null);

  readonly isValidName = computed(() => this.name().trim().length > 0);
  /** Vide : l'API place le niveau à la suite, ou ne change pas son ordre. */
  readonly isValidPosition = computed(
    () => this.position().trim() === '' || isIntBetween(this.position(), 0, 1000)
  );

  private readonly destroy$ = new Subject<void>();

  constructor(private locationService: LocationService) {}

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Le formulaire peut passer d'un niveau à l'autre sans être recréé. */
  ngOnChanges(): void {
    this.name.set(this.level()?.name ?? '');
    this.position.set(String(this.level()?.position ?? ''));
    this.submitted.set(false);
    this.submitError.set(null);
  }

  submit(): void {
    this.submitted.set(true);
    this.submitError.set(null);
    if (!this.isValidName() || !this.isValidPosition()) {
      return;
    }

    const payload: IVenueLevelPayload = { name: this.name().trim() };
    if (this.position().trim() !== '') {
      payload.position = Number(this.position());
    }
    const level = this.level();
    const request$ = level
      ? this.locationService.updateLevel(level.id, payload)
      : this.locationService.createLevel(this.locationId(), payload);

    this.isSubmitting.set(true);
    request$.pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.isSubmitting.set(false);
        this.saved.emit();
      },
      error: (error: HttpErrorResponse) => {
        this.isSubmitting.set(false);
        this.submitError.set(layoutErrorMessage(error));
      },
    });
  }
}
