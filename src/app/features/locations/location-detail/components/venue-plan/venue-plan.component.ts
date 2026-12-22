import { CommonModule } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';

import { IVenueLayout } from '@/app/_core/model';
import { buildPlan } from '../../venue-layout.utils';

/** Vue d'ensemble : la scène et les blocs de tous les niveaux, sans les sièges. */
@Component({
  selector: 'app-venue-plan',
  imports: [CommonModule],
  templateUrl: './venue-plan.component.html',
  styles: ``,
})
export class VenuePlanComponent {
  readonly layout = input.required<IVenueLayout>();
  readonly selectedBlockId = input<number | null>(null);
  readonly blockSelected = output<number>();

  readonly plan = computed(() => buildPlan(this.layout().levels.flatMap((level) => level.blocks)));

  readonly levelNames = computed(
    () => new Map(this.layout().levels.map((level) => [level.id, level.name]))
  );

  /** La scène est placée du bon côté des blocs ; « au centre » est seulement indiqué. */
  readonly directionClass = computed(() => {
    switch (this.layout().stagePosition) {
      case 'bottom':
        return 'flex-col-reverse';
      case 'left':
        return 'flex-row';
      case 'right':
        return 'flex-row-reverse';
      default:
        return 'flex-col';
    }
  });

  readonly isStageOnSide = computed(() => ['left', 'right'].includes(this.layout().stagePosition ?? ''));
}
