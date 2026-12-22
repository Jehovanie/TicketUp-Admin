import { IVenueBlock, IVenueLayout, IVenueSeat } from '@/app/_core/model';
import { buildPlan, isIntBetween, parseRowLabels, replaceSeat } from './venue-layout.utils';

const seat = (id: number, active = true): IVenueSeat => ({
  id, number: id, label: `A-${id}`, position: id, kind: 'standard', active,
});

const block = (id: number, gridX: number, gridY: number, seats: IVenueSeat[] = []): IVenueBlock => ({
  id, levelId: 1, name: `Bloc ${id}`, type: 'seated', gridX, gridY, rotation: 0,
  x: null, y: null, width: null, height: null, shape: 'rectangle', points: null, arcAngle: null,
  capacity: seats.filter((s) => s.active).length, rowCount: 1, seatCount: seats.length,
  rows: [{ id, label: 'A', position: 0, seats }],
});

describe('venue-layout.utils', () => {
  it('développe les intervalles et les listes de rangées', () => {
    expect(parseRowLabels('a-c')).toEqual(['A', 'B', 'C']);
    expect(parseRowLabels('9 - 11')).toEqual(['9', '10', '11']);
    expect(parseRowLabels('A-B, BIS')).toEqual(['A', 'B', 'BIS']);
  });

  it('refuse les rangées vides, inversées, en double ou trop nombreuses', () => {
    for (const input of ['', 'A,', 'C-A', 'A-C, b', '1-101', '1-60, 101-160', 'LIBELLETROPLONG']) {
      expect(parseRowLabels(input)).withContext(input).toBeNull();
    }
  });

  it('valide les entiers bornés', () => {
    expect(isIntBetween('0', 0, 5)).toBeTrue();
    for (const raw of ['', ' ', '1.5', '6', '-1', 'abc']) {
      expect(isIntBetween(raw, 0, 5)).withContext(raw).toBeFalse();
    }
  });

  it('compacte la grille et regroupe les blocs superposés', () => {
    const plan = buildPlan([block(1, -500, 0), block(2, 900, 7), block(3, 900, 7)]);
    expect(plan.columns).toBe(2);
    expect(plan.cells.map((c) => [c.column, c.row, c.blocks.length])).toEqual([[1, 1, 1], [2, 2, 2]]);
  });

  it('reporte un siège condamné sur toutes les capacités', () => {
    const target = block(1, 0, 0, [seat(1), seat(2)]);
    const other = block(2, 1, 0, [seat(3)]);
    const layout = {
      id: '1', name: 'Salle', size: 3, capacity: 3,
      levels: [{ id: 1, name: 'Parterre', position: 0, capacity: 3, blocks: [target, other] }],
    } as unknown as IVenueLayout;

    const result = replaceSeat(layout, 1, seat(1, false));

    expect([result.size, result.capacity, result.levels[0].capacity]).toEqual([2, 2, 2]);
    expect(result.levels[0].blocks.map((b) => b.capacity)).toEqual([1, 1]);
    expect(layout.levels[0].blocks[0].rows[0].seats[0].active).toBeTrue();
  });
});
