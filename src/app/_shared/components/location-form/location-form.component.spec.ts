import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { ILocation } from '@/app/_core/model';
import { environment } from '@/app/environements/environement';
import { NotificationService } from '@/app/_shared/services/notification.service';
import { LocationFormComponent } from './location-form.component';

describe('LocationFormComponent', () => {
  const url = `${environment.apiUrl}/locations`;
  let fixture: ComponentFixture<LocationFormComponent>;
  let component: LocationFormComponent;
  let httpMock: HttpTestingController;
  let created: ILocation[];

  const fill = (name: string, size: string) => {
    component.name.set(name);
    component.size.set(size);
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LocationFormComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: NotificationService,
          useValue: jasmine.createSpyObj<NotificationService>('NotificationService', ['success']),
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LocationFormComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    created = [];
    component.created.subscribe((location) => created.push(location));
    fixture.detectChanges();
  });

  afterEach(() => httpMock.verify());

  it('envoie le nom nettoyé et la capacité en nombre, puis émet le lieu déballé', () => {
    fill('  Coliseum ', '800');
    component.submit();

    const request = httpMock.expectOne({ method: 'POST', url });
    expect(request.request.body).toEqual({ name: 'Coliseum', size: 800 });

    request.flush(
      { message: 'ok', status: 201, data: { id: 12, name: 'Coliseum', size: 800 } },
      { status: 201, statusText: 'Created' }
    );
    expect(created.length).toBe(1);
    expect(+created[0].id).toBe(12);
  });

  it("n'appelle pas l'API si la saisie est invalide", () => {
    for (const [name, size] of [['', '10'], ['Salle', ''], ['Salle', '0'], ['Salle', '-5'], ['Salle', '10.5']]) {
      fill(name, size);
      component.submit();
    }
    httpMock.expectNone(url);
    expect(created).toEqual([]);
  });

  it('explique un doublon (409) et un refus de droits (403)', () => {
    fill('Coliseum', '800');

    component.submit();
    httpMock.expectOne(url).flush({ message: 'location.id' }, { status: 409, statusText: 'Conflict' });
    expect(component.submitError()).toContain('existe déjà');

    component.submit();
    httpMock.expectOne(url).flush({}, { status: 403, statusText: 'Forbidden' });
    expect(component.submitError()).toContain("pas le droit");
    expect(component.isSubmitting()).toBeFalse();
    expect(created).toEqual([]);
  });
});
