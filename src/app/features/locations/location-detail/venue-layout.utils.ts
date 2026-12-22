import { HttpErrorResponse } from '@angular/common/http';

import { IVenueBlock, IVenueLayout, IVenueSeat, SeatKind, StagePosition } from '@/app/_core/model';

/** Limites d'une génération (`VenueLayoutService` côté API). */
export const ROWS_LIMITS = { rows: 100, seatsPerRow: 200, seats: 10_000, labelLength: 10, startNumber: 10_000 };

export const SEAT_KINDS: { value: SeatKind; label: string; classes: string }[] = [
  { value: 'standard', label: 'Standard', classes: 'bg-primary-100 text-primary-800' },
  { value: 'wheelchair', label: 'Accessible PMR', classes: 'bg-secondary-500 text-white' },
  { value: 'folding', label: 'Strapontin', classes: 'bg-white text-primary-700 ring-1 ring-primary-300' },
  { value: 'restricted_view', label: 'Visibilité réduite', classes: 'bg-warning-100 text-warning-700' },
];

export const INACTIVE_SEAT_CLASSES = 'bg-gray-100 text-gray-400 line-through';

export const STAGE_POSITIONS: { value: StagePosition; label: string }[] = [
  { value: 'top', label: 'En haut' },
  { value: 'bottom', label: 'En bas' },
  { value: 'left', label: 'À gauche' },
  { value: 'right', label: 'À droite' },
  { value: 'center', label: 'Au centre' },
];

/** Vrai si `raw` est un entier entre `min` et `max` ; un champ vide ne l'est pas. */
export function isIntBetween(raw: string, min: number, max: number): boolean {
  const value = Number(raw);
  return raw.trim() !== '' && Number.isInteger(value) && value >= min && value <= max;
}

/**
 * Libellés de rangées saisis : intervalles (« A-M », « 1-20 ») et libellés
 * simples, séparés par des virgules. `null` si la saisie est invalide.
 * On envoie toujours la liste développée : l'API n'accepte pas de mélange.
 */
export function parseRowLabels(input: string): string[] | null {
  const labels: string[] = [];

  for (const part of input.split(',').map((p) => p.trim())) {
    const letters = /^([a-z])\s*-\s*([a-z])$/i.exec(part);
    const numbers = /^(\d{1,4})\s*-\s*(\d{1,4})$/.exec(part);

    if (letters || numbers) {
      const [from, to] = letters
        ? [letters[1], letters[2]].map((l) => l.toUpperCase().charCodeAt(0))
        : [numbers![1], numbers![2]].map(Number);
      if (from > to || to - from >= ROWS_LIMITS.rows) {
        return null;
      }
      for (let i = from; i <= to; i++) {
        labels.push(letters ? String.fromCharCode(i) : String(i));
      }
    } else if (part.length > 0 && part.length <= ROWS_LIMITS.labelLength) {
      labels.push(part);
    } else {
      return null;
    }
  }

  const unique = new Set(labels.map((label) => label.toLowerCase()));
  return unique.size === labels.length && labels.length <= ROWS_LIMITS.rows ? labels : null;
}

/** Case du plan : les blocs de mêmes coordonnées la partagent. */
export type PlanCell = { column: number; row: number; blocks: IVenueBlock[] };

/**
 * Range les blocs sur une grille CSS. Les coordonnées vont de −1000 à 1000 :
 * seul leur ordre compte, les colonnes et lignes vides sont supprimées.
 */
export function buildPlan(blocks: IVenueBlock[]): { columns: number; cells: PlanCell[] } {
  const ordered = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
  const xs = ordered(blocks.map((b) => b.gridX));
  const ys = ordered(blocks.map((b) => b.gridY));
  const cells = new Map<string, PlanCell>();

  for (const block of blocks) {
    const key = `${block.gridX}:${block.gridY}`;
    const cell = cells.get(key) ?? {
      column: xs.indexOf(block.gridX) + 1,
      row: ys.indexOf(block.gridY) + 1,
      blocks: [],
    };
    cell.blocks.push(block);
    cells.set(key, cell);
  }
  return { columns: xs.length, cells: [...cells.values()] };
}

/**
 * Reporte un siège modifié sans recharger tout le plan. Les capacités suivent
 * la règle de l'API : seuls les sièges actifs comptent.
 */
export function replaceSeat(layout: IVenueLayout, blockId: number, seat: IVenueSeat): IVenueLayout {
  let delta = 0;
  const levels = layout.levels.map((level) => {
    if (!level.blocks.some((block) => block.id === blockId)) {
      return level;
    }
    const blocks = level.blocks.map((block) => {
      if (block.id !== blockId) {
        return block;
      }
      const rows = block.rows.map((row) => {
        const previous = row.seats.find((s) => s.id === seat.id);
        if (!previous) {
          return row;
        }
        delta = Number(seat.active) - Number(previous.active);
        return { ...row, seats: row.seats.map((s) => (s.id === seat.id ? seat : s)) };
      });
      return { ...block, rows, capacity: block.capacity + delta };
    });
    return { ...level, blocks, capacity: level.capacity + delta };
  });

  const capacity = layout.capacity + delta;
  // L'API n'écrit jamais 0 : elle garde alors la dernière capacité connue.
  return { ...layout, levels, capacity, size: capacity > 0 ? capacity : layout.size };
}

export function layoutErrorMessage(error: HttpErrorResponse): string {
  if (error.status === 403) {
    return "Vous n'avez pas le droit de modifier ce lieu.";
  }
  const message = (error.error as { message?: unknown } | null)?.message;
  return [400, 404, 409].includes(error.status) && typeof message === 'string' && message.trim() !== ''
    ? message
    : "L'enregistrement a échoué. Réessayez.";
}
