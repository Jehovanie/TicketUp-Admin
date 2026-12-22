import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { AuthService } from '@/app/_core/services/auth/auth.service';
import { environment } from '@/app/environements/environement';
import { ConfirmService } from '@/app/_shared/services/confirm.service';
import { NotificationService } from '@/app/_shared/services/notification.service';
import { BlockFormComponent } from './components/block-form/block-form.component';
import { BlockSeatsComponent } from './components/block-seats/block-seats.component';
import { LocationInfoFormComponent } from './components/location-info-form/location-info-form.component';
import { LocationDetailComponent } from './location-detail.component';

const api = environment.apiUrl;
const envelope = (data: unknown) => ({ message: 'ok', status: 200, data });

const layout = () => ({
  id: 7, name: 'Coliseum', size: 2, address: null, city: 'Antananarivo', latitude: null, longitude: null,
  description: null, stagePosition: 'top', createdAt: '', updatedAt: '', capacity: 2,
  levels: [{
    id: 1, name: 'Parterre', position: 0, capacity: 2,
    blocks: [{
      id: 10, levelId: 1, name: 'Centre', type: 'seated', capacity: 2, gridX: 0, gridY: 3, rotation: 0,
      rowCount: 1, seatCount: 2,
      rows: [{ id: 20, label: 'A', position: 0, seats: [1, 2].map((n) => (
        { id: n, number: n, label: `A-${n}`, position: n, kind: 'standard', active: true }
      )) }],
    }],
  }],
});

describe('LocationDetailComponent', () => {
  const canManageLocations = signal(true);
  let fixture: ComponentFixture<LocationDetailComponent>;
  let component: LocationDetailComponent;
  let httpMock: HttpTestingController;

  const child = <T>(type: new (...args: never[]) => T): T =>
    fixture.debugElement.query(By.directive(type)).componentInstance;
  const text = (): string => fixture.nativeElement.textContent;
  const flushLayout = () => {
    httpMock.expectOne(`${api}/locations/7/layout`).flush(envelope(layout()));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    canManageLocations.set(true);
    await TestBed.configureTestingModule({
      imports: [LocationDetailComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ locationId: '7' }) } } },
        { provide: AuthService, useValue: { canManageLocations } },
        { provide: ConfirmService, useValue: { ask: () => of(true) } },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['success', 'error']) },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LocationDetailComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => httpMock.verify());

  it('affiche le plan sans action de modification pour un simple lecteur', () => {
    canManageLocations.set(false);
    flushLayout();
    component.selectedBlockId.set(10);
    fixture.detectChanges();

    expect(text()).toContain('Centre');
    expect(text()).not.toContain('Ajouter un niveau');
    expect(text()).not.toContain('Ajouter des rangées');
  });

  it("n'envoie pas la capacité d'un lieu qui a un plan", () => {
    flushLayout();
    component.isEditingInfo.set(true);
    fixture.detectChanges();
    child(LocationInfoFormComponent).submit();

    const request = httpMock.expectOne({ method: 'PATCH', url: `${api}/locations/7` });
    expect('size' in request.request.body).toBeFalse();
    request.flush(envelope({}));
    flushLayout();
  });

  it('crée un bloc debout avec sa capacité, sous les blocs existants', () => {
    flushLayout();
    component.blockForm.set({ levelId: 1, block: null });
    fixture.detectChanges();
    const form = child(BlockFormComponent);
    form.name.set('Fosse');
    form.type.set('standing');
    form.capacity.set('500');
    form.submit();

    const request = httpMock.expectOne({ method: 'POST', url: `${api}/levels/1/blocks` });
    expect(request.request.body).toEqual({
      name: 'Fosse', type: 'standing', capacity: 500, gridX: 0, gridY: 4, rotation: 0,
    });
    request.flush(envelope({}));
    flushLayout();
    expect(component.blockForm()).toBeNull();
  });

  it('génère des rangées, condamne un siège et supprime le bloc', () => {
    flushLayout();
    component.selectedBlockId.set(10);
    fixture.detectChanges();
    const seats = child(BlockSeatsComponent);

    seats.rows.set('B-C');
    seats.seatsPerRow.set('30');
    seats.generate();
    const generation = httpMock.expectOne({ method: 'POST', url: `${api}/blocks/10/rows/generate` });
    expect(generation.request.body).toEqual({ rows: ['B', 'C'], seatsPerRow: 30, startNumber: 1 });
    generation.flush(envelope({}));
    flushLayout();

    const seat = seats.block().rows[0].seats[0];
    seats.updateSeat(seat, { active: false });
    httpMock.expectOne({ method: 'PATCH', url: `${api}/seats/1` }).flush(envelope({ ...seat, active: false }));
    expect(component.layout()?.size).toBe(1);

    component.deleteBlock(component.blocks()[0]);
    httpMock.expectOne({ method: 'DELETE', url: `${api}/blocks/10` }).flush(envelope(null));
    flushLayout();
  });
});
