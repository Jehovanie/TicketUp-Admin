import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';

import { IVenueBackground, IVenueBlock, IVenueElement, IVenueLayout } from '@/app/_core/model';
import { environment } from '@/app/environements/environement';
import { ConfirmService } from '@/app/_shared/services/confirm.service';
import { NotificationService } from '@/app/_shared/services/notification.service';
import { VenueEditorComponent } from './venue-editor.component';
import { angleTo, outlinePoints, polygonFrame, resizeFrame, rotate, seatPoints } from './venue-editor.geometry';
import { blockFrame, CELL, locateErrors, seatPitch, toDraftPlan, validatePlan } from './venue-editor.utils';

const url = `${environment.apiUrl}/locations/7/layout`;
const envelope = (data: unknown) => ({ message: 'ok', status: 200, data });

const block = (id: number, gridX: number, changes: Partial<IVenueBlock> = {}): IVenueBlock => ({
  id, levelId: 1, name: `Tribune ${id}`, type: 'seated', capacity: 2, gridX, gridY: 0, rotation: 0,
  x: null, y: null, width: null, height: null, shape: 'rectangle', points: null, arcAngle: null,
  rowCount: 1, seatCount: 2,
  rows: [{ id, label: 'A', position: 0, seats: [1, 2].map((n) => (
    { id: id * 10 + n, number: n, label: `A-${n}`, position: n, kind: 'standard' as const, active: true }
  )) }],
  ...changes,
});
const bar: IVenueElement = {
  id: 5, levelId: null, kind: 'bar', label: null, x: 0, y: 400, width: 100, height: 40, rotation: 0,
};
const layout = (changes: Partial<IVenueLayout> = {}): IVenueLayout => ({
  id: '7', name: 'Coliseum', size: 4, capacity: 4, latitude: null, longitude: null, description: null,
  stagePosition: 'top', createdAt: '', updatedAt: '', elements: [bar], background: null, version: 3,
  levels: [{ id: 1, name: 'Parterre', position: 0, capacity: 4, blocks: [block(1, 0), block(2, 1)] }],
  ...changes,
});

describe('géométrie du plan', () => {
  const frame = { x: 100, y: 100, width: 100, height: 60, rotation: 0 };
  const free = { step: 1, keepRatio: false };

  it("calcule l'angle depuis le haut, de 0 à 359", () => {
    const center = { x: 0, y: 0 };
    expect(angleTo(center, { x: 10, y: 0 }, 15)).toBe(90);
    expect(angleTo(center, { x: -10, y: 0 }, 15)).toBe(270);
    expect(angleTo(center, { x: -0.01, y: -10 }, 1)).toBe(0);
  });

  it('redimensionne en gardant le côté opposé en place', () => {
    expect(resizeFrame(frame, [1, 0], { x: 250, y: 0 }, free)).toEqual({ x: 150, y: 100, width: 200, height: 60 });
    // Tourné à 90° : la poignée de droite se trouve en bas.
    expect(resizeFrame({ ...frame, rotation: 90 }, [1, 0], { x: 100, y: 250 }, free))
      .toEqual({ x: 100, y: 150, width: 200, height: 60 });
    expect(resizeFrame(frame, [1, 0], { x: -900, y: 0 }, free).width).toBe(10);
  });

  it('garde les proportions de l’image', () => {
    const { width, height } = resizeFrame(frame, [1, 1], { x: 250, y: 100 }, { step: 1, keepRatio: true });
    expect([width, height]).toEqual([200, 120]);
  });

  it('retrouve les sommets d’un polygone tourné après conversion', () => {
    const local = [{ x: -30, y: -20 }, { x: 90, y: -20 }, { x: 10, y: 60 }];
    const origin = { x: 500, y: 300, rotation: 90 };
    const result = polygonFrame(origin, local);
    const world = (from: { x: number; y: number }, point: { x: number; y: number }) => {
      const turned = rotate(point, 90);
      return [Math.round(from.x + turned.x), Math.round(from.y + turned.y)];
    };
    expect(outlinePoints({ shape: 'polygon', points: result.points, arcAngle: null }, result).map((p) => world(result, p)))
      .toEqual(local.map((p) => world(origin, p)));
  });

  it('garde tous les sièges dans le cadre, quelle que soit la forme', () => {
    const size = { width: 200, height: 100 };
    const triangle: [number, number][] = [[500, 0], [1000, 1000], [0, 1000]];
    for (const outline of [
      { shape: 'rectangle' as const, points: null, arcAngle: null },
      { shape: 'arc' as const, points: null, arcAngle: 60 },
      { shape: 'arc' as const, points: null, arcAngle: 300 },
      { shape: 'polygon' as const, points: triangle, arcAngle: null },
    ]) {
      const points = seatPoints(outline, size, [10, 12, 14]);
      expect(points.map((row) => row.length)).toEqual([10, 12, 14]);
      for (const { x, y } of points.flat()) {
        expect(Math.abs(x)).withContext(outline.shape).toBeLessThanOrEqual(100);
        expect(Math.abs(y)).withContext(outline.shape).toBeLessThanOrEqual(50);
      }
    }
    // Dans un triangle pointe en haut, la première rangée est la plus étroite.
    const [first, , last] = seatPoints({ shape: 'polygon', points: triangle, arcAngle: null }, size, [2, 2, 2]);
    expect(first[1].x - first[0].x).toBeLessThan(last[1].x - last[0].x);
  });
});

describe('brouillon du plan', () => {
  it('place un ancien bloc selon sa case, avec une taille qui tient dedans', () => {
    const seats = Array.from({ length: 64 }, () => block(1, 0).rows[0].seats[0]);
    const rows = Array.from({ length: 25 }, () => ({ id: 1, label: 'A', position: 0, seats }));
    const level = { id: 1, name: 'P', position: 0, capacity: 0, blocks: [block(1, 2, { rows })] };
    const { blocks } = toDraftPlan(layout({ levels: [level] }));
    const frame = blockFrame(blocks[0], seatPitch(blocks));
    expect([frame.x, frame.y]).toEqual([2 * CELL, 0]);
    expect(Math.hypot(frame.width, frame.height)).toBeLessThanOrEqual(CELL);
  });

  it('repère les noms en double et les textes vides', () => {
    const plan = toDraftPlan(layout({ elements: [{ ...bar, kind: 'text', label: ' ' }] }));
    plan.blocks[1].name = ' tribune 1 ';
    expect([...validatePlan(plan).keys()]).toEqual(['block-1', 'block-2', 'element-5']);
  });

  it("rattache les erreurs de l'API aux éléments envoyés", () => {
    const { blocks, elements } = toDraftPlan(layout());
    const errors = [{ path: 'blocks[1].name', message: 'A' }, { path: 'elements[0]', message: 'B' }, { message: 'C' }];
    expect([...locateErrors(errors, blocks, elements)]).toEqual([['block-2', 'A'], ['element-5', 'B']]);
  });
});

describe('VenueEditorComponent', () => {
  let fixture: ComponentFixture<VenueEditorComponent>;
  let component: VenueEditorComponent;
  let httpMock: HttpTestingController;
  let confirm: jasmine.SpyObj<ConfirmService>;
  let svg: SVGSVGElement;

  const find = (key: string) => component.plan().blocks.find((b) => b.key === key)!;
  const pointer = (target: Element, type: string, x: number, y: number) => {
    const { left, top } = svg.getBoundingClientRect();
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, clientX: left + x, clientY: top + y }));
    fixture.detectChanges();
  };
  const drag = (target: Element, from: [number, number], to: [number, number]) => {
    pointer(target, 'pointerdown', ...from);
    pointer(svg, 'pointermove', ...to);
    pointer(svg, 'pointerup', ...to);
  };
  const select = (key: string) => {
    component.selectedKey.set(key);
    fixture.detectChanges();
  };

  beforeEach(async () => {
    confirm = jasmine.createSpyObj<ConfirmService>('ConfirmService', ['ask']);
    await TestBed.configureTestingModule({
      imports: [VenueEditorComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ConfirmService, useValue: confirm },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['success', 'error']) },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(VenueEditorComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('layout', layout());
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    svg = fixture.nativeElement.querySelector('svg');
    // Un pointeur simulé ne peut pas être capturé.
    spyOn(svg, 'setPointerCapture');
    component.view.set({ x: 300, y: 300, scale: 0.5 });
    fixture.detectChanges();
  });

  afterEach(() => httpMock.verify());

  it('déplace librement un bloc, aligné ou non, puis annule et rétablit', () => {
    const target = svg.querySelector('[data-key="block-1"]')!;
    drag(target, [300, 300], [333, 300]);
    expect(find('block-1').x).toBe(60);
    component.undo();
    expect(find('block-1').x).toBe(0);
    expect(component.isDirty()).toBeFalse();
    component.redo();
    expect(find('block-1').x).toBe(60);
    component.undo();

    component.snap.set(false);
    drag(target, [300, 300], [333, 300]);
    expect(find('block-1').x).toBe(66);
  });

  it("un simple clic choisit l'élément sans créer d'étape à annuler", () => {
    drag(svg.querySelector('[data-key="element-5"]')!, [300, 500], [301, 501]);
    expect(component.selectedElement()?.kind).toBe('bar');
    expect(component.canUndo()).toBeFalse();
  });

  it('tourne et redimensionne avec les poignées', () => {
    component.view.set({ x: 300, y: 300, scale: 1 });
    component.change('block-1', { width: 100, height: 100 });
    select('block-1');
    drag(svg.querySelectorAll('[data-handle="resize"]')[4], [350, 350], [400, 370]);
    const { x, y, width, height } = find('block-1');
    expect([x, y, width, height]).toEqual([30, 10, 160, 120]);
    drag(svg.querySelector('[data-handle="rotate"]')!, [330, 220], [500, 310]);
    expect(find('block-1').rotation).toBe(90);
  });

  it('dessine une forme libre et la referme sur son premier point', () => {
    component.startDrawing();
    for (const [x, y] of [[300, 400], [400, 400], [400, 500], [302, 401]]) {
      pointer(svg, 'pointerdown', x, y);
    }
    const [created] = component.plan().blocks.slice(-1);
    expect(component.polygonDraft()).toBeNull();
    expect(created).toEqual(jasmine.objectContaining({
      id: null, shape: 'polygon', x: 100, y: 300, width: 200, height: 200,
      points: [[0, 0], [1000, 0], [1000, 1000]],
    }));
  });

  it('déplace, ajoute et retire un sommet', () => {
    component.change('block-1', { width: 200, height: 200 });
    component.changeShape(find('block-1'), 'polygon');
    select('block-1');
    drag(svg.querySelectorAll('[data-handle="vertex"]')[1], [350, 250], [400, 250]);
    expect(find('block-1')).toEqual(jasmine.objectContaining({ x: 50, width: 300, points: [[0, 0], [1000, 0], [667, 1000], [0, 1000]] }));

    drag(svg.querySelectorAll('[data-handle="midpoint"]')[3], [300, 300], [280, 300]);
    expect(find('block-1').points?.length).toBe(5);
    component.removeVertex(4);
    expect(find('block-1').points?.length).toBe(4);
  });

  it("n'envoie que ce qui a changé, puis repart du plan enregistré", () => {
    const saved = jasmine.createSpy('saved');
    component.saved.subscribe(saved);
    component.change('block-1', { x: 340 });
    component.save();

    const request = httpMock.expectOne({ method: 'PUT', url });
    expect(request.request.body).toEqual({
      version: 3,
      blocks: [{
        id: 1, levelId: 1, name: 'Tribune 1', type: 'seated', gridX: 2, gridY: 0,
        x: 340, y: 0, width: null, height: null, shape: 'rectangle', rotation: 0,
      }],
    });
    const result = layout({ version: 4 });
    result.levels[0].blocks[0].x = 340;
    request.flush(envelope(result));
    expect(component.isDirty()).toBeFalse();
    expect(saved).toHaveBeenCalledOnceWith(result);

    component.add('entrance', { x: 0, y: 0 });
    component.save();
    const second = httpMock.expectOne({ method: 'PUT', url });
    expect([second.request.body.version, second.request.body.blocks.length]).toEqual([4, 0]);
    expect(second.request.body.elements.map((e: { id: number | null }) => e.id)).toEqual([5, null]);
    second.flush(envelope(layout({ version: 5 })));
  });

  it("garde le brouillon et montre l'élément refusé", () => {
    component.change('block-2', { name: 'X' });
    component.save();
    httpMock.expectOne({ method: 'PUT', url }).flush(
      { message: 'Refusé', data: null, errors: [{ path: 'blocks[0].name', message: 'Nom pris' }] },
      { status: 409, statusText: 'Conflict' }
    );
    expect(component.failures().get('block-2')).toBe('Nom pris');
    expect(component.hasConflict()).toBeFalse();
    expect(component.isDirty()).toBeTrue();
  });

  it('propose de recharger quand le plan a changé ailleurs', () => {
    confirm.ask.and.returnValue(of(true));
    component.change('block-2', { name: 'X' });
    component.save();
    httpMock.expectOne({ method: 'PUT', url }).flush(
      { message: 'Version', data: null, errors: [{ message: 'Version' }] },
      { status: 409, statusText: 'Conflict' }
    );
    expect(component.hasConflict()).toBeTrue();
    component.reload();
    httpMock.expectOne(url).flush(envelope(layout({ version: 9 })));
    expect(component.isDirty()).toBeFalse();
    expect(component.hasConflict()).toBeFalse();
  });

  it("ajoute une image de fond sans perdre le brouillon, et suit sa version", () => {
    const image: IVenueBackground = {
      path: '/locations/7/background?v=a', imageWidth: 1600, imageHeight: 800,
      x: 0, y: 0, width: 800, height: 400, opacity: 50,
    };
    component.change('block-1', { x: 100 });
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'plan.png', { type: 'image/png' })] });
    component.onImageSelected(input);
    httpMock.expectOne({ method: 'POST', url: `${environment.apiUrl}/locations/7/background` }).flush(envelope(image));
    httpMock.expectOne(url).flush(envelope(layout({ background: image, version: 4 })));
    fixture.detectChanges();

    expect(find('block-1').x).toBe(100);
    expect(svg.querySelector('image')?.getAttribute('href')).toBe(`${environment.apiUrl}${image.path}`);
    component.undo();
    expect(component.plan().background?.width).toBe(800);
    expect(component.isDirty()).toBeFalse();

    component.change('background', { opacity: 20 });
    component.save();
    const { body } = httpMock.expectOne({ method: 'PUT', url }).request;
    expect(body).toEqual({ version: 4, blocks: [], background: { x: 0, y: 0, width: 800, height: 400, opacity: 20 } });
  });

  it('demande confirmation avant de perdre des modifications', () => {
    const closed = jasmine.createSpy('closed');
    component.closed.subscribe(closed);
    confirm.ask.and.returnValue(of(false));

    component.change('block-1', { x: 3 });
    component.close();
    expect(closed).not.toHaveBeenCalled();
    component.undo();
    component.close();
    expect(confirm.ask).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledTimes(1);
  });
});
