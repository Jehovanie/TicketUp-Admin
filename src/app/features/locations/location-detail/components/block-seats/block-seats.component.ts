import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, input, OnChanges, OnDestroy, output, signal, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { filter, Subject, switchMap, takeUntil, tap } from 'rxjs';

import { IVenueBlock, IVenueRow, IVenueSeat, SeatKind } from '@/app/_core/model';
import { LocationService } from '@/app/_core/services/location/location.service';
import { BtnLoadingComponent } from '@/app/_shared/components/btn-loading/btn-loading.component';
import { ConfirmService } from '@/app/_shared/services/confirm.service';
import {
  INACTIVE_SEAT_CLASSES,
  isIntBetween,
  layoutErrorMessage,
  parseRowLabels,
  ROWS_LIMITS,
  SEAT_KINDS,
} from '../../venue-layout.utils';

/** Rangées et sièges d'un bloc assis : affichage, génération et modification. */
@Component({
  selector: 'app-block-seats',
  imports: [CommonModule, FormsModule, MatIconModule, BtnLoadingComponent],
  templateUrl: './block-seats.component.html',
  styles: ``,
})
export class BlockSeatsComponent implements OnChanges, OnDestroy {
  readonly block = input.required<IVenueBlock>();
  readonly canEdit = input(false);

  /** Des rangées ont été ajoutées ou supprimées : le plan est à relire. */
  readonly rowsChanged = output<void>();
  readonly seatChanged = output<IVenueSeat>();

  readonly seatKinds = SEAT_KINDS;
  readonly inactiveClasses = INACTIVE_SEAT_CLASSES;
  readonly limits = ROWS_LIMITS;

  readonly isGenerating = signal(false);
  readonly rows = signal('');
  readonly seatsPerRow = signal('');
  readonly startNumber = signal('1');
  readonly submitted = signal(false);

  readonly isBusy = signal(false);
  readonly error = signal<string | null>(null);
  readonly selectedSeatId = signal<number | null>(null);

  readonly rowLabels = computed(() => parseRowLabels(this.rows()));
  readonly isValidSeatsPerRow = computed(() => isIntBetween(this.seatsPerRow(), 1, ROWS_LIMITS.seatsPerRow));
  readonly isValidStartNumber = computed(() => isIntBetween(this.startNumber(), 1, ROWS_LIMITS.startNumber));
  /** Sièges à créer, ou `null` tant que la saisie est incomplète. */
  readonly seatTotal = computed(() => {
    const labels = this.rowLabels();
    return labels && this.isValidSeatsPerRow() ? labels.length * Number(this.seatsPerRow()) : null;
  });

  readonly selectedSeat = computed<IVenueSeat | null>(() => {
    const id = this.selectedSeatId();
    if (id === null) {
      return null;
    }
    for (const row of this.block().rows) {
      const seat = row.seats.find((s) => s.id === id);
      if (seat) {
        return seat;
      }
    }
    return null;
  });

  private readonly destroy$ = new Subject<void>();

  constructor(private locationService: LocationService, private confirm: ConfirmService) {}

  ngOnChanges(changes: SimpleChanges): void {
    const previous = changes['block']?.previousValue as IVenueBlock | undefined;
    if (previous && previous.id !== this.block().id) {
      this.closeGenerator();
      this.selectedSeatId.set(null);
      this.error.set(null);
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  readonly trackById = (_index: number, item: { id: number }) => item.id;

  seatClasses(seat: IVenueSeat): string {
    return seat.active
      ? SEAT_KINDS.find((kind) => kind.value === seat.kind)?.classes ?? ''
      : INACTIVE_SEAT_CLASSES;
  }

  seatTitle(seat: IVenueSeat): string {
    const kind = SEAT_KINDS.find((k) => k.value === seat.kind)?.label ?? seat.kind;
    return `${seat.label} · ${kind}${seat.active ? '' : ' · condamné'}`;
  }

  closeGenerator(): void {
    this.isGenerating.set(false);
    this.rows.set('');
    this.seatsPerRow.set('');
    this.startNumber.set('1');
    this.submitted.set(false);
  }

  generate(): void {
    this.submitted.set(true);
    const rows = this.rowLabels();
    const total = this.seatTotal();
    if (!rows || total === null || total > ROWS_LIMITS.seats || !this.isValidStartNumber()) {
      return;
    }

    this.start();
    this.locationService
      .generateRows(this.block().id, {
        rows,
        seatsPerRow: Number(this.seatsPerRow()),
        startNumber: Number(this.startNumber()),
      })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.isBusy.set(false);
          this.closeGenerator();
          this.rowsChanged.emit();
        },
        error: (error: HttpErrorResponse) => this.fail(error),
      });
  }

  deleteRow(row: IVenueRow): void {
    this.confirm
      .ask({
        title: `Supprimer la rangée ${row.label} ?`,
        message: `Ses ${row.seats.length} sièges seront supprimés définitivement.`,
        confirmLabel: 'Supprimer',
        tone: 'danger',
      })
      .pipe(
        filter((confirmed) => confirmed),
        tap(() => this.start()),
        switchMap(() => this.locationService.deleteRow(row.id)),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: () => {
          this.isBusy.set(false);
          this.rowsChanged.emit();
        },
        error: (error: HttpErrorResponse) => this.fail(error),
      });
  }

  updateSeat(seat: IVenueSeat, changes: { kind?: SeatKind; active?: boolean }): void {
    this.start();
    this.locationService
      .updateSeat(seat.id, changes)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (updated) => {
          this.isBusy.set(false);
          this.seatChanged.emit(updated);
        },
        error: (error: HttpErrorResponse) => this.fail(error),
      });
  }

  private start(): void {
    this.isBusy.set(true);
    this.error.set(null);
  }

  private fail(error: HttpErrorResponse): void {
    this.isBusy.set(false);
    this.error.set(layoutErrorMessage(error));
  }
}
