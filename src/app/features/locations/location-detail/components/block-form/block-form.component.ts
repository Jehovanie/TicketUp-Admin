import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, input, OnChanges, OnDestroy, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subject, takeUntil } from 'rxjs';

import { IVenueBlock, IVenueBlockPayload, VenueBlockType } from '@/app/_core/model';
import { LocationService } from '@/app/_core/services/location/location.service';
import { BtnLoadingComponent } from '@/app/_shared/components/btn-loading/btn-loading.component';
import { isIntBetween, layoutErrorMessage } from '../../venue-layout.utils';

/** Création d'un bloc dans un niveau, ou modification si `block` est fourni. */
@Component({
  selector: 'app-block-form',
  imports: [CommonModule, FormsModule, BtnLoadingComponent],
  templateUrl: './block-form.component.html',
  styles: ``,
})
export class BlockFormComponent implements OnChanges, OnDestroy {
  readonly levelId = input.required<number>();
  readonly block = input<IVenueBlock | null>(null);
  /** Ligne proposée pour un nouveau bloc, afin de ne pas recouvrir les autres. */
  readonly defaultGridY = input(0);

  readonly saved = output<void>();
  readonly cancelled = output<void>();

  readonly name = signal('');
  readonly type = signal<VenueBlockType>('seated');
  readonly capacity = signal('');
  readonly gridX = signal('0');
  readonly gridY = signal('0');
  readonly rotation = signal('0');

  readonly submitted = signal(false);
  readonly isSubmitting = signal(false);
  readonly submitError = signal<string | null>(null);

  /** L'API refuse de transformer en espace libre un bloc qui a des rangées. */
  readonly isTypeLocked = computed(() => (this.block()?.rowCount ?? 0) > 0);

  readonly isValidName = computed(() => this.name().trim().length > 0);
  readonly isValidCapacity = computed(
    () => this.type() === 'seated' || isIntBetween(this.capacity(), 1, 2_147_483_647)
  );
  readonly isValidGridX = computed(() => isIntBetween(this.gridX(), -1000, 1000));
  readonly isValidGridY = computed(() => isIntBetween(this.gridY(), -1000, 1000));
  readonly isValidRotation = computed(() => isIntBetween(this.rotation(), 0, 359));

  private readonly destroy$ = new Subject<void>();

  constructor(private locationService: LocationService) {}

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Le formulaire peut passer d'un bloc à l'autre sans être recréé. */
  ngOnChanges(): void {
    const block = this.block();
    this.name.set(block?.name ?? '');
    this.type.set(block?.type ?? 'seated');
    this.capacity.set(block?.type === 'standing' ? String(block.capacity) : '');
    this.gridX.set(String(block?.gridX ?? 0));
    this.gridY.set(String(block?.gridY ?? this.defaultGridY()));
    this.rotation.set(String(block?.rotation ?? 0));
    this.submitted.set(false);
    this.submitError.set(null);
  }

  submit(): void {
    this.submitted.set(true);
    this.submitError.set(null);
    if (
      !this.isValidName() ||
      !this.isValidCapacity() ||
      !this.isValidGridX() ||
      !this.isValidGridY() ||
      !this.isValidRotation()
    ) {
      return;
    }

    const payload: IVenueBlockPayload = {
      name: this.name().trim(),
      type: this.type(),
      gridX: Number(this.gridX()),
      gridY: Number(this.gridY()),
      rotation: Number(this.rotation()),
    };
    if (payload.type === 'standing') {
      payload.capacity = Number(this.capacity());
    }
    const block = this.block();
    // La position libre de l'éditeur visuel masquerait la nouvelle case.
    if (block && (block.gridX !== payload.gridX || block.gridY !== payload.gridY)) {
      payload.x = null;
      payload.y = null;
    }
    const request$ = block
      ? this.locationService.updateBlock(block.id, payload)
      : this.locationService.createBlock(this.levelId(), payload);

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
