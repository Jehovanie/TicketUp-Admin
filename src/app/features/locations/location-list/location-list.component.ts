import { CommonModule } from '@angular/common';
import { Component, computed, OnDestroy, OnInit, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';

import { ILocation } from '@/app/_core/model';
import { AuthService } from '@/app/_core/services/auth/auth.service';
import { LocationService } from '@/app/_core/services/location/location.service';
import { LoadingComponent } from '@/app/_shared/components/loading/loading.component';
import { LocationFormComponent } from '@/app/_shared/components/location-form/location-form.component';

@Component({
  selector: 'app-location-list',
  imports: [CommonModule, RouterLink, MatIconModule, MatTooltipModule, LoadingComponent, LocationFormComponent],
  templateUrl: './location-list.component.html',
  host: { class: 'block h-full' },
  styles: ``,
})
export class LocationListComponent implements OnInit, OnDestroy {
  readonly locations = signal<ILocation[]>([]);
  readonly isLoading = signal(true);
  readonly error = signal<string | null>(null);
  readonly query = signal('');
  readonly isCreating = signal(false);

  /**
   * Recherche locale : `GET /locations` n'a pas de filtre par nom et le service
   * charge de toute façon la liste complète.
   */
  readonly filteredLocations = computed(() => {
    const query = this.normalize(this.query().trim());
    return this.locations()
      .filter((location) => this.normalize(`${location.name} ${location.city ?? ''}`).includes(query))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  });

  private readonly destroy$ = new Subject<void>();

  constructor(private locationService: LocationService, private auth: AuthService) {}

  get canCreate(): boolean {
    return this.auth.canManageLocations();
  }

  ngOnInit(): void {
    this.loadLocations();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  loadLocations(): void {
    this.isLoading.set(true);
    this.error.set(null);

    this.locationService
      .getAllLocations()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (locations) => {
          this.locations.set(locations);
          this.isLoading.set(false);
        },
        error: () => {
          this.error.set('Impossible de charger les lieux.');
          this.isLoading.set(false);
        },
      });
  }

  onCreated(location: ILocation): void {
    this.locations.update((all) => [...all, location]);
    // Un filtre actif pourrait masquer le lieu qui vient d'être créé.
    this.query.set('');
    this.isCreating.set(false);
  }

  private normalize(text: string): string {
    return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  }
}
