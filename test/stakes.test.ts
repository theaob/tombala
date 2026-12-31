import { expect, it } from 'vitest';
import { settle, share } from '../server/stakes.ts';

it('splits evenly and never loses a kuruş', () => {
  expect(share(1_000, 3)).toEqual([334, 333, 333]);
  expect(share(1_000, 0)).toEqual([]);
});

it('always pays out exactly the pot', () => {
  for (let i = 0; i < 5_000; i++) {
    const rnd = (n: number) => Math.floor(Math.random() * n);
    const cinko1 = rnd(100);
    const pot = rnd(1_000_000);
    const winners = { cinko1: rnd(5), cinko2: rnd(5), tombala: 1 + rnd(5) };
    const paid = settle(pot, { price: 1, cinko1, cinko2: rnd(100 - cinko1) }, winners);
    expect(Object.values(paid).flat().reduce((a, b) => a + b, 0)).toBe(pot);
  }
});
