import {
  type Ledger,
  MAX_CARD_PRICE,
  PRIZES,
  type Prize,
  type Stakes,
  type WinnerAmounts,
} from '../shared/protocol.ts';

/** Checks what the host sent; null when it makes no sense. */
export function parseStakes(raw: unknown): Stakes | null {
  if (!raw || typeof raw !== 'object') return null;
  const { price, cinko1, cinko2 } = raw as Record<string, unknown>;
  const whole = (n: unknown, min: number, max: number): n is number =>
    Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
  if (!whole(price, 1, MAX_CARD_PRICE) || !whole(cinko1, 0, 100) || !whole(cinko2, 0, 100)) return null;
  // Tombala gets the rest, and that has to be something.
  if (cinko1 + cinko2 >= 100) return null;
  return { price, cinko1, cinko2 };
}

/** The pot divided over the prizes, in kuruş. Always adds up to the pot. */
export function splitPot(pot: number, stakes: Stakes): Record<Prize, number> {
  const cinko1 = Math.floor((pot * stakes.cinko1) / 100);
  const cinko2 = Math.floor((pot * stakes.cinko2) / 100);
  return { cinko1, cinko2, tombala: pot - cinko1 - cinko2 };
}

/** Equal shares; when it does not divide evenly, the first to claim get the odd kuruş. */
export function share(amount: number, winners: number): number[] {
  if (!winners) return [];
  const each = Math.floor(amount / winners);
  const odd = amount - each * winners;
  return Array.from({ length: winners }, (_, i) => each + (i < odd ? 1 : 0));
}

/** What each winner gets once the game is over. A Çinko nobody claimed goes to Tombala. */
export function settle(pot: number, stakes: Stakes, winners: Record<Prize, number>): WinnerAmounts {
  const amounts = splitPot(pot, stakes);
  for (const prize of ['cinko1', 'cinko2'] as const) {
    if (winners[prize]) continue;
    amounts.tombala += amounts[prize];
    amounts[prize] = 0;
  }
  return Object.fromEntries(PRIZES.map((p) => [p, share(amounts[p], winners[p])])) as WinnerAmounts;
}

/** Who paid and won what in this room, over all rounds, also for those who have left. */
export class Accounts {
  private readonly rows = new Map<string, Ledger>();

  add(player: { id: string; name: string; color: number }, change: { paid?: number; won?: number }) {
    const row = this.rows.get(player.id) ?? { id: player.id, name: player.name, color: player.color, paid: 0, won: 0 };
    row.paid += change.paid ?? 0;
    row.won += change.won ?? 0;
    // A cancelled first round leaves nothing worth listing.
    if (row.paid || row.won) this.rows.set(player.id, row);
    else this.rows.delete(player.id);
  }

  names(): string[] {
    return [...this.rows.values()].map((r) => r.name);
  }

  view(): Ledger[] {
    return [...this.rows.values()].sort((a, b) => b.won - b.paid - (a.won - a.paid));
  }
}
