import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  OnDestroy,
  OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { filter, Observable, of, Subject, switchMap, takeUntil, tap } from 'rxjs';

import {
  EVENT_IMAGE_RULES,
  ISaveLayoutPayload,
  IVenueBackground,
  IVenueLayout,
  VenueBlockType,
  VenueElementKind,
  VenueShape,
} from '@/app/_core/model';
import { LocationService } from '@/app/_core/services/location/location.service';
import { ConfirmService } from '@/app/_shared/services/confirm.service';
import { NotificationService } from '@/app/_shared/services/notification.service';
import { layoutErrorMessage } from '../../venue-layout.utils';
import {
  angleTo,
  Box,
  clampPosition,
  Frame,
  frameBox,
  normalizeAngle,
  outlinePoints,
  Point,
  POLYGON_LIMITS,
  polygonFrame,
  POSITION_LIMIT,
  resizeFrame,
  SIZE_LIMITS,
  snapTo,
  toLocal,
  unionBox,
} from './venue-editor.geometry';
import {
  applyChanges,
  BACKGROUND_KEY,
  backgroundChanged,
  BlockDrawing,
  blockFrame,
  CELL,
  changedBlocks,
  DraftBlock,
  DraftElement,
  DraftPlan,
  drawBlock,
  ELEMENT_KINDS,
  elementsChanged,
  freeName,
  freeSpot,
  isSamePlan,
  ItemChanges,
  locateErrors,
  MAX_ELEMENTS,
  ROTATION_STEP,
  seatPitch,
  SNAP_STEP,
  stageBox,
  toBlockPayload,
  toDraftPlan,
  toElementPayload,
  toPlacement,
  validatePlan,
} from './venue-editor.utils';

/** Taille à l'écran (px) à partir de laquelle les sièges sont dessinés. */
const MIN_SEAT_PIXELS = 3;
const ZOOM = { min: 0.002, max: 12, step: 1.25 };
/** Distance (px) pour refermer un polygone en cliquant son premier point. */
const CLOSE_DISTANCE = 12;

const HANDLES: [number, number][] = [
  [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0],
];

const NUMBER_LIMITS = {
  x: [-POSITION_LIMIT, POSITION_LIMIT],
  y: [-POSITION_LIMIT, POSITION_LIMIT],
  width: [SIZE_LIMITS.min, SIZE_LIMITS.max],
  height: [SIZE_LIMITS.min, SIZE_LIMITS.max],
  rotation: [0, 359],
  arcAngle: [10, 350],
  opacity: [0, 100],
} as const;

type NumberField = keyof typeof NUMBER_LIMITS;
type PaletteItem = VenueBlockType | VenueElementKind;

type Gesture =
  | { kind: 'pan'; from: Point; view: Point }
  | { kind: 'move'; from: Point; key: string; frame: Frame }
  | { kind: 'rotate'; key: string; frame: Frame }
  | { kind: 'resize'; key: string; frame: Frame; handle: [number, number] }
  | { kind: 'vertex'; key: string; frame: Frame; vertices: Point[]; index: number };

/**
 * Éditeur visuel du plan : blocs, décor et image à décalquer.
 *
 * Tout se passe dans un brouillon local, avec annulation, envoyé en une seule
 * requête (`PUT /layout`, tout ou rien). Seule l'image de fond est envoyée ou
 * supprimée immédiatement ; son placement, lui, fait partie du brouillon.
 */
@Component({
  selector: 'app-venue-editor',
  imports: [CommonModule, MatIconModule, MatTooltipModule],
  templateUrl: './venue-editor.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'block',
    '(window:keydown)': 'onKeydown($event)',
    '(window:beforeunload)': 'onBeforeUnload($event)',
  },
  styles: ``,
})
export class VenueEditorComponent implements OnInit, OnDestroy {
  /** Lu à l'ouverture : une nouvelle valeur n'écrase pas le brouillon. */
  readonly layout = input.required<IVenueLayout>();

  /** Plan tel qu'enregistré par l'API. */
  readonly saved = output<IVenueLayout>();
  readonly closed = output<void>();

  readonly elementKinds = ELEMENT_KINDS;
  readonly imageAccept = EVENT_IMAGE_RULES.accept;

  private readonly canvas = viewChild.required<ElementRef<SVGSVGElement>>('canvas');

  // ----------------------------------------------------------- Brouillon

  private readonly emptyPlan: DraftPlan = { blocks: [], elements: [], background: null };
  /** Dernier plan enregistré, et sa version côté API. */
  private readonly baseline = signal<DraftPlan>(this.emptyPlan);
  private version = 0;

  readonly plan = signal<DraftPlan>(this.emptyPlan);
  private readonly past = signal<DraftPlan[]>([]);
  private readonly future = signal<DraftPlan[]>([]);
  readonly canUndo = computed(() => this.past().length > 0);
  readonly canRedo = computed(() => this.future().length > 0);
  readonly isDirty = computed(() => !isSamePlan(this.plan(), this.baseline()));

  readonly errors = computed(() => validatePlan(this.plan()));
  /** Refus de l'API au dernier enregistrement, par `key`. */
  readonly failures = signal(new Map<string, string>());
  readonly saveError = signal<string | null>(null);
  /** Le plan a changé côté serveur depuis sa lecture. */
  readonly hasConflict = signal(false);
  /** Une requête est en cours : le plan ne se modifie plus. */
  readonly isBusy = signal(false);

  /** Image elle-même ; son placement est dans `plan().background`. */
  readonly background = signal<IVenueBackground | null>(null);
  readonly backgroundUrl = computed(() => {
    const background = this.background();
    return background ? this.locationService.backgroundUrl(background) : null;
  });

  // ----------------------------------------------------------- Affichage

  readonly snap = signal(true);
  private readonly step = computed(() => (this.snap() ? SNAP_STEP : 1));
  readonly hiddenLevels = signal(new Set<number>());

  /** Modification en cours à la souris, pas encore validée. */
  private readonly preview = signal<{ key: string; changes: ItemChanges } | null>(null);
  private readonly displayed = computed(() => {
    const preview = this.preview();
    return preview ? applyChanges(this.plan(), preview.key, preview.changes) : this.plan();
  });
  readonly placement = computed(() => this.displayed().background);

  readonly view = signal({ x: 0, y: 0, scale: 1 });
  readonly transform = computed(() => {
    const { x, y, scale } = this.view();
    return `translate(${x} ${y}) scale(${scale})`;
  });
  /** Grille dessinée en fond CSS : elle couvre la vue sans élément SVG. */
  readonly gridSize = computed(() => {
    const size = CELL * this.view().scale;
    return size >= 8 ? `${size}px ${size}px` : '0 0';
  });
  readonly gridOffset = computed(() => {
    const { x, y, scale } = this.view();
    return `${x - (CELL * scale) / 2}px ${y - (CELL * scale) / 2}px`;
  });

  private readonly pitch = computed(() => seatPitch(this.displayed().blocks));
  /** Dessins déjà calculés : déplacer un bloc ne recalcule pas les sièges des autres. */
  private readonly drawings = new WeakMap<DraftBlock, { size: string; drawing: BlockDrawing }>();

  readonly blockShapes = computed(() =>
    this.displayed()
      .blocks.filter((block) => !this.hiddenLevels().has(block.levelId))
      .map((block) => {
        const frame = blockFrame(block, this.pitch());
        const name = block.name.trim() || 'Sans nom';
        const capacity = block.type === 'standing' ? block.capacity ?? 0 : block.source?.capacity ?? 0;
        return {
          key: block.key,
          block,
          frame,
          ...this.drawing(block, frame),
          label: name.length > 18 ? `${name.slice(0, 17)}…` : name,
          detail: `${capacity.toLocaleString('fr')} ${block.type === 'standing' ? 'debout' : 'assises'}`,
          title: `${name}, rotation ${block.rotation} degrés`,
        };
      })
  );

  readonly elementShapes = computed(() =>
    this.displayed()
      .elements.filter((element) => element.levelId === null || !this.hiddenLevels().has(element.levelId))
      .map((element) => {
        const kind = ELEMENT_KINDS.find((k) => k.value === element.kind)!;
        const label = element.label?.trim() ?? '';
        return {
          key: element.key,
          element,
          kind,
          // Un mur sans nom reste un simple trait.
          label: label || (element.kind === 'wall' ? '' : kind.label),
          title: label ? `${kind.label} : ${label}` : kind.label,
        };
      })
  );

  readonly problems = computed(() => new Set([...this.errors().keys(), ...this.failures().keys()]));

  private readonly blocksBox = computed<Box>(
    () =>
      unionBox(this.blockShapes().map(({ frame }) => frameBox(frame))) ??
      { x: -CELL / 2, y: -CELL / 2, width: CELL, height: CELL }
  );
  readonly stage = computed(() =>
    this.displayed().elements.some((element) => element.kind === 'stage')
      ? null
      : stageBox(this.blocksBox(), this.layout().stagePosition)
  );

  // ----------------------------------------------------------- Sélection

  readonly selectedKey = signal<string | null>(null);
  readonly selectedBlock = computed(
    () => this.displayed().blocks.find((block) => block.key === this.selectedKey()) ?? null
  );
  readonly selectedElement = computed(
    () => this.displayed().elements.find((element) => element.key === this.selectedKey()) ?? null
  );
  readonly isBackgroundSelected = computed(
    () => this.selectedKey() === BACKGROUND_KEY && this.placement() !== null
  );
  readonly selectedFrame = computed(() => this.frameOf(this.displayed(), this.selectedKey()));

  /** Les poignées gardent leur taille à l'écran quand on zoome. */
  readonly handleScale = computed(() => 1 / this.view().scale);

  readonly handles = computed(() => {
    const frame = this.selectedFrame();
    // Un polygone se modifie par ses sommets, et sa taille dans le panneau.
    if (!frame || this.selectedBlock()?.shape === 'polygon') {
      return [];
    }
    const { scale } = this.view();
    const isFlat = frame.height * scale < 30;
    const isNarrow = frame.width * scale < 30;
    return HANDLES.filter(([hx, hy]) => {
      if (this.isBackgroundSelected()) return hx !== 0 && hy !== 0;
      if (isFlat && isNarrow) return hx === 1 && hy === 1;
      if (isFlat) return hy === 0;
      return isNarrow ? hx === 0 : true;
    }).map(([hx, hy]) => ({
      handle: [hx, hy] as [number, number],
      x: (hx * frame.width) / 2,
      y: (hy * frame.height) / 2,
    }));
  });

  readonly vertices = computed<Point[]>(() => {
    const block = this.selectedBlock();
    const frame = this.selectedFrame();
    return block?.shape === 'polygon' && frame ? outlinePoints(block, frame) : [];
  });
  /** Tirer le milieu d'un côté y ajoute un sommet. */
  readonly midpoints = computed<Point[]>(() => {
    const vertices = this.vertices();
    return vertices.length >= POLYGON_LIMITS.max
      ? []
      : vertices.map((a, i) => {
          const b = vertices[(i + 1) % vertices.length];
          return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        });
  });

  // --------------------------------------------------------------- Dessin

  /** Sommets déjà posés du polygone en cours ; `null` hors de ce mode. */
  readonly polygonDraft = signal<Point[] | null>(null);
  private readonly cursor = signal<Point | null>(null);
  readonly drawingLine = computed(() => {
    const cursor = this.cursor();
    return [...(this.polygonDraft() ?? []), ...(cursor ? [cursor] : [])].map(({ x, y }) => `${x},${y}`).join(' ');
  });

  private gesture: Gesture | null = null;
  private dragged: PaletteItem | null = null;
  private nextKey = 1;
  private readonly destroy$ = new Subject<void>();

  constructor(
    private locationService: LocationService,
    private confirm: ConfirmService,
    private notification: NotificationService
  ) {
    // La vue ne peut être cadrée qu'une fois la zone de dessin mesurable.
    afterNextRender(() => this.fit());
  }

  ngOnInit(): void {
    this.reset(this.layout());
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  readonly trackByKey = (_index: number, item: { key: string }) => item.key;
  readonly trackById = (_index: number, item: { id: number }) => item.id;
  readonly trackByIndex = (index: number) => index;

  private reset(layout: IVenueLayout): void {
    const plan = toDraftPlan(layout);
    this.version = layout.version;
    this.background.set(layout.background);
    this.baseline.set(plan);
    this.plan.set(plan);
    this.past.set([]);
    this.future.set([]);
    this.failures.set(new Map());
    this.saveError.set(null);
    this.hasConflict.set(false);
    if (!this.frameOf(plan, this.selectedKey())) {
      this.selectedKey.set(null);
    }
  }

  private drawing(block: DraftBlock, frame: Frame): BlockDrawing {
    const size = `${frame.width}x${frame.height}`;
    const cached = this.drawings.get(block);
    if (cached?.size === size) {
      return cached.drawing;
    }
    const drawing = drawBlock(block, frame);
    this.drawings.set(block, { size, drawing });
    return drawing;
  }

  showSeats(seatSize: number): boolean {
    return seatSize * this.view().scale >= MIN_SEAT_PIXELS;
  }

  private frameOf(plan: DraftPlan, key: string | null): Frame | null {
    if (key === BACKGROUND_KEY) {
      return plan.background && { ...plan.background, rotation: 0 };
    }
    const block = plan.blocks.find((b) => b.key === key);
    return block ? blockFrame(block, this.pitch()) : plan.elements.find((e) => e.key === key) ?? null;
  }

  // --------------------------------------------------------------- Gestes

  onPointerDown(event: PointerEvent, key: string | null = null): void {
    if (event.button !== 0 || this.gesture) {
      return;
    }
    event.stopPropagation();
    if (this.polygonDraft()) {
      this.addVertex(event);
      return;
    }

    this.selectedKey.set(key);
    const from = this.toCanvas(event);
    const frame = this.frameOf(this.plan(), key);
    if (!key || !frame) {
      const { x, y } = this.view();
      this.start(event, { kind: 'pan', from, view: { x, y } });
    } else {
      this.start(event, { kind: 'move', from, key, frame });
    }
  }

  onRotateStart(event: PointerEvent): void {
    this.startOnSelection(event, (key, frame) => ({ kind: 'rotate', key, frame }));
  }

  onResizeStart(event: PointerEvent, handle: [number, number]): void {
    this.startOnSelection(event, (key, frame) => ({ kind: 'resize', key, frame, handle }));
  }

  /** `isNew` : le sommet est ajouté au milieu du côté qui suit `index`. */
  onVertexStart(event: PointerEvent, index: number, isNew = false): void {
    const vertices = [...this.vertices()];
    if (isNew) {
      vertices.splice(index + 1, 0, this.midpoints()[index]);
    }
    this.startOnSelection(event, (key, frame) => ({
      kind: 'vertex', key, frame, vertices, index: isNew ? index + 1 : index,
    }));
  }

  removeVertex(index: number): void {
    const block = this.selectedBlock();
    const frame = this.selectedFrame();
    const vertices = this.vertices().filter((_, i) => i !== index);
    if (block && frame && vertices.length >= POLYGON_LIMITS.min) {
      this.change(block.key, polygonFrame(frame, vertices));
    }
  }

  private startOnSelection(event: PointerEvent, create: (key: string, frame: Frame) => Gesture): void {
    const key = this.selectedKey();
    const frame = this.selectedFrame();
    if (event.button === 0 && !this.gesture && key && frame) {
      event.stopPropagation();
      this.start(event, create(key, frame));
    }
  }

  private start(event: PointerEvent, gesture: Gesture): void {
    if (this.isBusy() && gesture.kind !== 'pan') {
      return;
    }
    this.gesture = gesture;
    // Le geste continue même si le pointeur sort de la zone.
    this.canvas().nativeElement.setPointerCapture(event.pointerId);
  }

  onPointerMove(event: PointerEvent): void {
    if (this.polygonDraft()) {
      this.cursor.set(this.snapPoint(this.toPlan(this.toCanvas(event))));
      return;
    }
    const gesture = this.gesture;
    if (!gesture) {
      return;
    }
    const point = this.toCanvas(event);

    if (gesture.kind === 'pan') {
      const { view, from } = gesture;
      this.view.update((v) => ({ ...v, x: view.x + point.x - from.x, y: view.y + point.y - from.y }));
      return;
    }

    const pointer = this.toPlan(point);
    const { key, frame } = gesture;
    let changes: ItemChanges;
    switch (gesture.kind) {
      case 'move': {
        const { scale } = this.view();
        const dx = (point.x - gesture.from.x) / scale;
        const dy = (point.y - gesture.from.y) / scale;
        // Un petit tremblement pendant un clic ne doit pas déplacer l'élément.
        if (Math.hypot(point.x - gesture.from.x, point.y - gesture.from.y) < 3 && !this.preview()) {
          return;
        }
        changes = this.snapPoint({ x: frame.x + dx, y: frame.y + dy });
        break;
      }
      case 'rotate':
        changes = { rotation: angleTo(frame, pointer, event.shiftKey ? 1 : ROTATION_STEP) };
        break;
      case 'resize':
        changes = resizeFrame(frame, gesture.handle, pointer, {
          step: this.step(),
          keepRatio: key === BACKGROUND_KEY,
        });
        break;
      case 'vertex': {
        const moved = toLocal(frame, this.snapPoint(pointer));
        changes = polygonFrame(frame, gesture.vertices.map((v, i) => (i === gesture.index ? moved : v)));
        break;
      }
    }
    this.preview.set({ key, changes });
  }

  onPointerUp(): void {
    const preview = this.preview();
    this.cancelGesture();
    if (preview) {
      this.change(preview.key, preview.changes);
    }
  }

  cancelGesture(): void {
    this.gesture = null;
    this.preview.set(null);
  }

  /** Molette seule : la page défile. Avec Ctrl / ⌘ (ou pincement) : zoom. */
  onWheel(event: WheelEvent): void {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      this.zoomAt(Math.exp(-event.deltaY * 0.005), this.toCanvas(event));
    }
  }

  zoom(direction: 1 | -1): void {
    const { width, height } = this.canvasSize();
    this.zoomAt(ZOOM.step ** direction, { x: width / 2, y: height / 2 });
  }

  /** Cadre tout le plan : blocs, décor, scène et image. */
  fit(): void {
    const { elements, background } = this.plan();
    const stage = this.stage();
    const boxes = [this.blocksBox(), ...elements.map(frameBox)];
    if (stage) boxes.push(stage);
    if (background) boxes.push(frameBox({ ...background, rotation: 0 }));
    this.frame(unionBox(boxes)!, 1.5);
  }

  focusSelected(): void {
    const frame = this.selectedFrame();
    if (frame) {
      this.frame(frameBox(frame), ZOOM.max);
    }
  }

  private zoomAt(factor: number, at: Point): void {
    this.view.update((view) => {
      const scale = Math.min(ZOOM.max, Math.max(ZOOM.min, view.scale * factor));
      const ratio = scale / view.scale;
      return { scale, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio };
    });
  }

  private frame(box: Box, maxScale: number): void {
    const { width, height } = this.canvasSize();
    const margin = 48;
    const scale = Math.min(
      maxScale,
      Math.max(ZOOM.min, Math.min((width - margin * 2) / box.width, (height - margin * 2) / box.height))
    );
    this.view.set({
      scale,
      x: width / 2 - (box.x + box.width / 2) * scale,
      y: height / 2 - (box.y + box.height / 2) * scale,
    });
  }

  private canvasSize(): { width: number; height: number } {
    return this.canvas().nativeElement.getBoundingClientRect();
  }

  private toCanvas(event: MouseEvent): Point {
    const { left, top } = this.canvas().nativeElement.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  }

  private toPlan(point: Point): Point {
    const { x, y, scale } = this.view();
    return { x: (point.x - x) / scale, y: (point.y - y) / scale };
  }

  private snapPoint({ x, y }: Point): Point {
    return {
      x: clampPosition(snapTo(x, this.step())),
      y: clampPosition(snapTo(y, this.step())),
    };
  }

  // ------------------------------------------------------ Polygone à la main

  startDrawing(): void {
    this.selectedKey.set(null);
    this.cursor.set(null);
    this.polygonDraft.set([]);
  }

  cancelDrawing(): void {
    this.polygonDraft.set(null);
    this.cursor.set(null);
  }

  private addVertex(event: PointerEvent): void {
    const points = this.polygonDraft()!;
    const at = this.toCanvas(event);
    if (points.length >= POLYGON_LIMITS.min) {
      const { x, y, scale } = this.view();
      const first = { x: points[0].x * scale + x, y: points[0].y * scale + y };
      if (Math.hypot(first.x - at.x, first.y - at.y) <= CLOSE_DISTANCE) {
        this.finishDrawing();
        return;
      }
    }
    const point = this.snapPoint(this.toPlan(at));
    const last = points.at(-1);
    if (last?.x !== point.x || last?.y !== point.y) {
      this.polygonDraft.set([...points, point]);
    }
    if (points.length + 1 >= POLYGON_LIMITS.max) {
      this.finishDrawing();
    }
  }

  finishDrawing(): void {
    const points = this.polygonDraft() ?? [];
    const box = unionBox(points.map((point) => ({ ...point, width: 0, height: 0 })));
    if (points.length < POLYGON_LIMITS.min || !box || Math.min(box.width, box.height) < SIZE_LIMITS.min) {
      this.notification.error('Posez au moins trois points qui forment une surface.', 'Forme incomplète');
      return;
    }
    this.cancelDrawing();
    this.addBlock('seated', { shape: 'polygon', ...polygonFrame({ x: 0, y: 0, rotation: 0 }, points) });
  }

  // -------------------------------------------------------------- Palette

  onPaletteDragStart(event: DragEvent, item: PaletteItem): void {
    this.dragged = item;
    // Firefox ne démarre pas de glisser-déposer sans données.
    event.dataTransfer?.setData('text/plain', item);
  }

  onPaletteDragEnd(): void {
    this.dragged = null;
  }

  onDragOver(event: DragEvent): void {
    if (this.dragged) {
      event.preventDefault();
    }
  }

  onDrop(event: DragEvent): void {
    if (this.dragged) {
      event.preventDefault();
      this.add(this.dragged, this.snapPoint(this.toPlan(this.toCanvas(event))));
      this.dragged = null;
    }
  }

  /** Sans `at` (clic ou clavier) : près du centre de la vue, à un endroit libre. */
  add(item: PaletteItem, at?: Point): void {
    const { width, height } = this.canvasSize();
    const { blocks, elements } = this.plan();
    const position =
      at ??
      this.snapPoint(freeSpot([...blocks, ...elements], this.toPlan({ x: width / 2, y: height / 2 })));
    if (item === 'seated' || item === 'standing') {
      this.addBlock(item, position);
    } else {
      this.addElement(item, position);
    }
  }

  private addBlock(type: VenueBlockType, changes: Partial<DraftBlock> & Point): void {
    const level = this.layout().levels.find((l) => !this.hiddenLevels().has(l.id));
    if (!level) {
      this.notification.error('Affichez au moins un niveau pour y ajouter un bloc.', 'Aucun niveau affiché');
      return;
    }
    const plan = this.plan();
    const block: DraftBlock = {
      key: `new-${this.nextKey++}`,
      id: null,
      levelId: level.id,
      name: freeName(plan.blocks, level.id, type === 'standing' ? 'Espace debout' : 'Bloc'),
      type,
      capacity: type === 'standing' ? 100 : null,
      width: null,
      height: null,
      shape: 'rectangle',
      points: null,
      arcAngle: null,
      rotation: 0,
      source: null,
      ...changes,
    };
    this.commit({ ...plan, blocks: [...plan.blocks, block] });
    this.selectedKey.set(block.key);
  }

  private addElement(kind: VenueElementKind, position: Point): void {
    const plan = this.plan();
    if (plan.elements.length >= MAX_ELEMENTS) {
      this.notification.error(`Un plan contient au plus ${MAX_ELEMENTS} éléments de décor.`, 'Décor complet');
      return;
    }
    const element: DraftElement = {
      key: `new-${this.nextKey++}`,
      id: null,
      levelId: null,
      kind,
      label: kind === 'text' ? 'Texte' : null,
      ...position,
      ...ELEMENT_KINDS.find((k) => k.value === kind)!.size,
      rotation: 0,
    };
    this.commit({ ...plan, elements: [...plan.elements, element] });
    this.selectedKey.set(element.key);
  }

  // --------------------------------------------------------- Modification

  /** Applique une modification au brouillon, en une étape annulable. */
  change(key: string, changes: ItemChanges): void {
    this.commit(applyChanges(this.plan(), key, changes));
  }

  changeType(block: DraftBlock, type: VenueBlockType): void {
    this.change(block.key, { type, capacity: type === 'standing' ? block.capacity ?? 100 : null });
  }

  changeShape(block: DraftBlock, shape: VenueShape): void {
    this.change(block.key, {
      shape,
      arcAngle: shape === 'arc' ? 90 : null,
      // Départ : les quatre coins du bloc, à déplacer ensuite.
      points: shape === 'polygon' ? [[0, 0], [1000, 0], [1000, 1000], [0, 1000]] : null,
    });
  }

  /** Champ numérique du panneau : une valeur hors bornes est ignorée et le champ rétabli. */
  changeNumber(key: string, field: NumberField, current: number | null, target: HTMLInputElement): void {
    const value = Number(target.value);
    const [min, max] = NUMBER_LIMITS[field];
    if (target.value.trim() !== '' && Number.isInteger(value) && value >= min && value <= max) {
      this.change(key, { [field]: value });
    } else {
      target.value = String(current ?? '');
    }
  }

  readonly canRemoveSelected = computed(
    // Un bloc enregistré se supprime depuis la fiche, avec ses sièges.
    () => this.selectedElement() !== null || this.selectedBlock()?.id === null
  );

  removeSelected(): void {
    const key = this.selectedKey();
    if (!this.canRemoveSelected() || this.isBusy()) {
      return;
    }
    const plan = this.plan();
    this.commit({
      ...plan,
      blocks: plan.blocks.filter((block) => block.key !== key),
      elements: plan.elements.filter((element) => element.key !== key),
    });
    this.selectedKey.set(null);
  }

  toggleLevel(levelId: number): void {
    const hidden = new Set(this.hiddenLevels());
    if (!hidden.delete(levelId)) {
      hidden.add(levelId);
      if ((this.selectedBlock() ?? this.selectedElement())?.levelId === levelId) {
        this.selectedKey.set(null);
      }
    }
    this.hiddenLevels.set(hidden);
  }

  undo(): void {
    this.travel(this.past, this.future);
  }

  redo(): void {
    this.travel(this.future, this.past);
  }

  private commit(plan: DraftPlan): void {
    if (this.isBusy() || isSamePlan(plan, this.plan())) {
      return;
    }
    this.past.update((past) => [...past, this.plan()]);
    this.future.set([]);
    this.plan.set(plan);
  }

  private travel(from: typeof this.past, to: typeof this.past): void {
    const target = from().at(-1);
    if (!target || this.isBusy()) {
      return;
    }
    this.cancelGesture();
    from.update((steps) => steps.slice(0, -1));
    to.update((steps) => [...steps, this.plan()]);
    this.plan.set(target);
  }

  onKeydown(event: KeyboardEvent): void {
    const target = event.target;
    // Dans un champ, le clavier garde son rôle habituel ; une boîte de dialogue aussi.
    if (target instanceof Element && target.closest('input, select, textarea, [role="alertdialog"]')) {
      return;
    }
    if (this.polygonDraft()) {
      if (event.key === 'Escape') {
        this.cancelDrawing();
      } else if (event.key === 'Enter' && !(target instanceof HTMLButtonElement)) {
        event.preventDefault();
        this.finishDrawing();
      }
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() === 'z') {
        event.preventDefault();
        event.shiftKey ? this.redo() : this.undo();
      }
      return;
    }
    // Les touches suivantes agissent seulement depuis le plan.
    if (target instanceof Node && this.canvas().nativeElement.contains(target)) {
      this.onPlanKeydown(event);
    }
  }

  private onPlanKeydown(event: KeyboardEvent): void {
    const focused = (event.target as Element).closest('[data-key]')?.getAttribute('data-key');
    const key = focused ?? this.selectedKey();
    const frame = this.frameOf(this.plan(), key);
    if (!key || !frame) {
      return;
    }
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const move = moves[event.key];

    this.selectedKey.set(key);
    if (move) {
      this.change(key, {
        x: clampPosition(frame.x + move[0] * this.step()),
        y: clampPosition(frame.y + move[1] * this.step()),
      });
    } else if (event.key.toLowerCase() === 'r' && key !== BACKGROUND_KEY) {
      const step = event.shiftKey ? -ROTATION_STEP : ROTATION_STEP;
      this.change(key, { rotation: normalizeAngle(frame.rotation + step) });
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      this.removeSelected();
    } else if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }
    event.preventDefault();
  }

  // ------------------------------------------------------- Image de fond

  onImageSelected(target: HTMLInputElement): void {
    const file = target.files?.[0];
    // Vider l'input permet de re-choisir le même fichier.
    target.value = '';
    if (!file || this.isBusy()) {
      return;
    }
    if (!EVENT_IMAGE_RULES.acceptedTypes.includes(file.type) || file.size > EVENT_IMAGE_RULES.maxSizeBytes) {
      this.notification.error('Choisissez une image JPEG, PNG ou WebP de 5 Mo maximum.', 'Image refusée');
      return;
    }
    this.sendBackground(this.locationService.uploadBackground(+this.layout().id, file));
  }

  removeBackground(): void {
    this.confirm
      .ask({
        title: "Supprimer l'image de fond ?",
        message: 'Elle sera supprimée tout de suite. Le reste du plan ne change pas.',
        confirmLabel: 'Supprimer',
        tone: 'danger',
      })
      .pipe(filter((confirmed) => confirmed), takeUntil(this.destroy$))
      .subscribe(() => this.sendBackground(this.locationService.deleteBackground(+this.layout().id)));
  }

  private sendBackground(request$: Observable<IVenueBackground | null>): void {
    this.cancelGesture();
    this.isBusy.set(true);
    request$
      .pipe(
        tap((background) => this.setBackground(background)),
        // L'écriture a changé la version du plan, que sa réponse ne donne pas.
        switchMap(() => this.locationService.getLayout(+this.layout().id)),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: ({ version }) => {
          this.isBusy.set(false);
          // Un autre écart que +1 : quelqu'un d'autre a modifié le plan. On garde
          // l'ancienne version, pour que l'enregistrement signale le conflit.
          if (version === this.version + 1) {
            this.version = version;
          }
        },
        error: (error: HttpErrorResponse) => {
          this.isBusy.set(false);
          this.notification.error(layoutErrorMessage(error), 'Image de fond');
        },
      });
  }

  /** L'image ne s'annule pas : toutes les étapes reçoivent son nouveau placement. */
  private setBackground(image: IVenueBackground | null): void {
    const background = toPlacement(image);
    const replace = (plan: DraftPlan): DraftPlan => ({ ...plan, background });
    this.background.set(image);
    this.baseline.update(replace);
    this.plan.update(replace);
    this.past.update((steps) => steps.map(replace));
    this.future.update((steps) => steps.map(replace));
    this.selectedKey.set(background ? BACKGROUND_KEY : null);
  }

  selectBackground(): void {
    this.selectedKey.set(this.isBackgroundSelected() ? null : BACKGROUND_KEY);
  }

  readonly backgroundKey = BACKGROUND_KEY;

  // ------------------------------------------------------- Enregistrement

  save(): void {
    if (this.isBusy() || !this.isDirty()) {
      return;
    }
    const [invalid] = this.errors().keys();
    if (invalid) {
      this.selectedKey.set(invalid);
      this.notification.error('Corrigez les éléments signalés en rouge.', 'Plan incomplet');
      return;
    }

    this.cancelGesture();
    this.failures.set(new Map());
    this.saveError.set(null);
    this.hasConflict.set(false);

    const plan = this.plan();
    const blocks = changedBlocks(plan, this.baseline());
    const payload: ISaveLayoutPayload = { version: this.version, blocks: blocks.map(toBlockPayload) };
    if (elementsChanged(plan, this.baseline())) {
      payload.elements = plan.elements.map(toElementPayload);
    }
    if (plan.background && backgroundChanged(plan, this.baseline())) {
      payload.background = plan.background;
    }

    this.isBusy.set(true);
    this.locationService
      .saveLayout(+this.layout().id, payload)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (layout) => {
          this.isBusy.set(false);
          this.reset(layout);
          this.notification.success('Le plan est enregistré.', 'Plan mis à jour');
          this.saved.emit(layout);
        },
        error: (error: HttpErrorResponse) => {
          this.isBusy.set(false);
          const details = (error.error as { errors?: { path?: string; message: string }[] } | null)?.errors ?? [];
          this.failures.set(locateErrors(details, blocks, plan.elements));
          this.hasConflict.set(error.status === 409 && !details.some((detail) => detail.path));
          this.saveError.set(layoutErrorMessage(error));
        },
      });
  }

  /** Après un conflit : repart du plan du serveur, en abandonnant le brouillon. */
  reload(): void {
    this.confirmDiscard('Recharger le plan ?', 'Recharger')
      .pipe(
        filter((confirmed) => confirmed),
        tap(() => this.isBusy.set(true)),
        switchMap(() => this.locationService.getLayout(+this.layout().id)),
        takeUntil(this.destroy$)
      )
      .subscribe({
        next: (layout) => {
          this.isBusy.set(false);
          this.reset(layout);
          this.saved.emit(layout);
        },
        error: (error: HttpErrorResponse) => {
          this.isBusy.set(false);
          this.saveError.set(layoutErrorMessage(error));
        },
      });
  }

  // ------------------------------------------------------------ Fermeture

  /** Émet `true` s'il n'y a rien à perdre, ou si l'utilisateur l'accepte. */
  confirmDiscard(title = 'Quitter sans enregistrer ?', confirmLabel = 'Quitter'): Observable<boolean> {
    if (this.isBusy()) {
      this.notification.error('Attendez la fin de l’enregistrement.', 'Enregistrement en cours');
      return of(false);
    }
    return this.isDirty()
      ? this.confirm.ask({
          title,
          message: 'Les modifications non enregistrées du plan seront perdues.',
          confirmLabel,
          cancelLabel: "Rester dans l'éditeur",
          tone: 'danger',
        })
      : of(true);
  }

  close(): void {
    this.confirmDiscard()
      .pipe(takeUntil(this.destroy$))
      .subscribe((confirmed) => confirmed && this.closed.emit());
  }

  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.isDirty() || this.isBusy()) {
      event.preventDefault();
    }
  }
}
