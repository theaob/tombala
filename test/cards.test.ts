import { describe, expect, it } from 'vitest';
import { columnNumbers, completedRows, generateGrid, gridNumbers } from '../server/cards.ts';

describe('generateGrid', () => {
  it('always makes a valid Tombala card', () => {
    for (let i = 0; i < 5_000; i++) {
      const grid = generateGrid();
      expect(grid).toHaveLength(3);
      for (const row of grid) {
        expect(row).toHaveLength(9);
        expect(row.filter((n) => n !== null)).toHaveLength(5);
      }
      expect(new Set(gridNumbers(grid)).size).toBe(15);
      for (let col = 0; col < 9; col++) {
        const column = grid.map((row) => row[col]!).filter((n) => n !== null);
        expect(column.length).toBeGreaterThan(0);
        expect(column).toEqual([...column].sort((a, b) => a - b));
        for (const n of column) expect(columnNumbers(col)).toContain(n);
      }
    }
  });

  it('covers exactly 1 to 90 across the columns', () => {
    const all = Array.from({ length: 9 }, (_, col) => columnNumbers(col)).flat();
    expect(all).toEqual(Array.from({ length: 90 }, (_, i) => i + 1));
  });
});

describe('completedRows', () => {
  it('counts only fully marked rows', () => {
    const grid = generateGrid();
    const row = (i: number) => grid[i]!.filter((n) => n !== null);
    expect(completedRows(grid, new Set())).toBe(0);
    expect(completedRows(grid, new Set(row(1).slice(1)))).toBe(0);
    expect(completedRows(grid, new Set(row(1)))).toBe(1);
    expect(completedRows(grid, new Set([...row(0), ...row(2)]))).toBe(2);
    expect(completedRows(grid, new Set(gridNumbers(grid)))).toBe(3);
  });
});
