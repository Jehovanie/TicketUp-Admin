import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, input, OnDestroy, OnInit, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subject, takeUntil } from 'rxjs';

import { ILocationDetail, IUpdateLocationPayload, StagePosition } from '@/app/_core/model';
import { LocationService } from '@/app/_core/services/location/location.service';
import { BtnLoadingComponent } from '@/app/_shared/components/btn-loading/btn-loading.component';
import { isIntBetween, layoutErrorMessage, STAGE_POSITIONS } from '../../venue-layout.utils';

@Component({
  selector: 'app-location-info-form',
  imports: [CommonModule, FormsModule, BtnLoadingComponent],
  templateUrl: './location-info-form.component.html',
  styles: ``,
})
export class LocationInfoFormComponent implements OnInit, OnDestroy {
  readonly location = input.required<ILocationDetail>();
  /** Le lieu a un plan : sa capacité est calculée par l'API, plus saisie. */
  readonly hasPlan = input(false);

  readonly saved = output<void>();
  readonly cancelled = output<void>();

  readonly stagePositions = STAGE_POSITIONS;

  readonly name = signal('');
  readonly size = signal('');
  readonly address = signal('');
  readonly city = signal('');
  readonly latitude = signal('');
  readonly longitude = signal('');
  readonly description = signal('');
  readonly stagePosition = signal<StagePosition | ''>('');

  readonly submitted = signal(false);
  readonly isSubmitting = signal(false);
  readonly submitError = signal<string | null>(null);

  readonly isValidName = computed(() => this.name().trim().length > 0);
  readonly isValidSize = computed(() => this.hasPlan() || isIntBetween(this.size(), 1, 2_147_483_647));
  readonly isValidLatitude = computed(() => this.isCoordinate(this.latitude(), 90));
  readonly isValidLongitude = computed(() => this.isCoordinate(this.longitude(), 180));

  private readonly destroy$ = new Subject<void>();

  constructor(private locationService: LocationService) {}

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  ngOnInit(): void {
    const location = this.location();
    this.name.set(location.name);
    this.size.set(String(location.size));
    this.address.set(location.address ?? '');
    this.city.set(location.city ?? '');
    this.latitude.set(String(location.latitude ?? ''));
    this.longitude.set(String(location.longitude ?? ''));
    this.description.set(location.description ?? '');
    this.stagePosition.set(location.stagePosition ?? '');
  }

  submit(): void {
    this.submitted.set(true);
    this.submitError.set(null);
    if (!this.isValidName() || !this.isValidSize() || !this.isValidLatitude() || !this.isValidLongitude()) {
      return;
    }

    const payload: IUpdateLocationPayload = {
      name: this.name().trim(),
      address: this.address().trim() || null,
      city: this.city().trim() || null,
      latitude: this.toCoordinate(this.latitude()),
      longitude: this.toCoordinate(this.longitude()),
      description: this.description().trim() || null,
      stagePosition: this.stagePosition() || null,
    };
    if (!this.hasPlan()) {
      payload.size = Number(this.size());
    }

    this.isSubmitting.set(true);
    this.locationService.updateLocation(+this.location().id, payload).pipe(takeUntil(this.destroy$)).subscribe({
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

  private isCoordinate(raw: string, limit: number): boolean {
    return raw.trim() === '' || Math.abs(Number(raw)) <= limit;
  }

  private toCoordinate(raw: string): number | null {
    return raw.trim() === '' ? null : Number(raw);
  }
}
