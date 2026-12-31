import { randomInt } from 'node:crypto';
import { COLS, type Grid, MAX_NUMBER, NUMBERS_PER_CARD, NUMBERS_PER_ROW, ROWS } from '../shared/protocol.ts';

export function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

export const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Column 0 holds 1–9, column 1 holds 10–19 … column 8 holds 80–90. */
export function columnNumbers(col: number): number[] {
  return range(col === 0 ? 1 : col * 10, col === COLS - 1 ? MAX_NUMBER : col * 10 + 9);
}

/**
 * How many numbers go in each column: at least one, at most three, 15 in total.
 */
function columnCounts(): number[] {
  const counts = Array<number>(COLS).fill(1);
  for (let extra = NUMBERS_PER_CARD - COLS; extra > 0; ) {
    const col = randomInt(COLS);
    if (counts[col]! < ROWS) {
      counts[col]!++;
      extra--;
    }
  }
  return counts;
}

/** A classic card: 5 numbers a row, every column used, columns ascending downwards. */
export function generateGrid(): Grid {
  const counts = columnCounts();
  const grid: Grid = Array.from({ length: ROWS }, () => Array<number | null>(COLS).fill(null));
  const space = Array<number>(ROWS).fill(NUMBERS_PER_ROW);

  // Fullest columns first, always into the emptiest rows: this never dead-ends.
  const cols = shuffle(range(0, COLS - 1)).sort((a, b) => counts[b]! - counts[a]!);
  for (const col of cols) {
    const rows = shuffle(range(0, ROWS - 1))
      .sort((a, b) => space[b]! - space[a]!)
      .slice(0, counts[col])
      .sort((a, b) => a - b);
    const numbers = shuffle(columnNumbers(col))
      .slice(0, counts[col])
      .sort((a, b) => a - b);
    rows.forEach((row, i) => {
      grid[row]![col] = numbers[i]!;
      space[row]!--;
    });
  }
  return grid;
}

export const gridNumbers = (grid: Grid): number[] => grid.flat().filter((n) => n !== null);

export function completedRows(grid: Grid, marks: ReadonlySet<number>): number {
  return grid.filter((row) => row.every((n) => n === null || marks.has(n))).length;
}
