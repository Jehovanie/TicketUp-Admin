import { Routes } from '@angular/router';
import type { LocationDetailComponent } from './location-detail/location-detail.component';

export const LOCATIONS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./location-list/location-list.component').then((m) => m.LocationListComponent),
  },
  {
    path: ':locationId',
    // Le plan peut contenir des modifications non enregistrées.
    canDeactivate: [(component: LocationDetailComponent) => component.confirmLeave()],
    loadComponent: () =>
      import('./location-detail/location-detail.component').then((m) => m.LocationDetailComponent),
  },
];
