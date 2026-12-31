import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gridNumbers } from '../server/cards.ts';
import { type Connection, Lobby } from '../server/lobby.ts';
import { CHAT_HISTORY, DRAW_HOLD_MS, FALSE_CLAIM_LOCK_MS, HOST_GRACE_MS, SEAT_GRACE_MS, WIN_HOLD_MS } from '../server/room.ts';
import { cleanChat, cleanName } from '../server/text.ts';
import type { ClientMessage, RoomView, ServerMessage } from '../shared/protocol.ts';

class Client {
  log: ServerMessage[] = [];
  wasReplaced = false;
  conn: Connection = { send: (m) => this.log.push(structuredClone(m)), replaced: () => (this.wasReplaced = true) };
  constructor(readonly lobby: Lobby) {}
  say(msg: ClientMessage) {
    this.lobby.receive(this.conn, msg);
    return this;
  }
  all<T extends ServerMessage['t']>(t: T) {
    return this.log.filter((m): m is Extract<ServerMessage, { t: T }> => m.t === t);
  }
  get session() {
    return this.all('joined').at(-1)!;
  }
  get room(): RoomView {
    vi.advanceTimersByTime(100);
    return this.all('state').at(-1)!.room;
  }
  markAll() {
    const { drawn, you } = this.room;
    you.cards.forEach((card, i) => {
      for (const n of gridNumbers(card.grid)) if (drawn.includes(n)) this.say({ t: 'mark', card: i, n });
    });
    return this;
  }
  /** Rows complete on the best card, by drawn numbers. */
  rows() {
    const { drawn, you } = this.room;
    return Math.max(...you.cards.map((c) => c.grid.filter((r) => r.every((n) => n === null || drawn.includes(n))).length));
  }
}

let lobby: Lobby;
beforeEach(() => {
  vi.useFakeTimers();
  lobby = new Lobby();
});
afterEach(() => vi.useRealTimers());

function table(...names: string[]) {
  const [first, ...rest] = names.map(() => new Client(lobby));
  first!.say({ t: 'create', name: names[0]! });
  rest.forEach((c, i) => c.say({ t: 'join', code: first!.session.code, name: names[i + 1]! }));
  return [first!, ...rest];
}
const draw = (host: Client) => {
  vi.advanceTimersByTime(DRAW_HOLD_MS);
  host.say({ t: 'draw' });
};
const drawUntil = (host: Client, done: () => boolean) => {
  for (let i = 0; i < 95 && !done(); i++) draw(host);
  expect(done()).toBe(true);
};

describe('lobby', () => {
  it('lets players in by code, in any case, with distinct names', () => {
    const [host] = table('Ayşe');
    const b = new Client(lobby).say({ t: 'join', code: host!.session.code.toLowerCase(), name: 'ayşe' });
    expect(b.room.players.map((p) => p.name)).toEqual(['Ayşe', 'ayşe 2']);
    expect(b.room.hostId).toBe(host!.room.you.id);
  });

  it('refuses unknown rooms and empty names', () => {
    expect(new Client(lobby).say({ t: 'join', code: 'ZZZZ', name: 'a' }).log).toEqual([{ t: 'error', code: 'no-room' }]);
    expect(new Client(lobby).say({ t: 'create', name: '  \u200b ' }).log).toEqual([{ t: 'error', code: 'bad-name' }]);
    expect(cleanName('  çok \n uzun bir isim yazdım ')).toBe('çok uzun bir isi');
  });

  it('gives everyone exactly one card when playing for fun', () => {
    const [host] = table('A');
    host!.say({ t: 'cards', count: 3 });
    const before = host!.room.you.cards;
    expect(before).toHaveLength(1);
    host!.say({ t: 'reroll' });
    expect(host!.room.you.cards).toHaveLength(1);
    expect(host!.room.you.cards).not.toEqual(before);
    expect(host!.room).toMatchObject({ stakes: null, pot: 0, ledger: [] });
  });

  it('only lets the host run the game', () => {
    const [host, guest] = table('A', 'B');
    guest!.say({ t: 'start' });
    expect(host!.room.phase).toBe('lobby');
    guest!.say({ t: 'kick', id: host!.room.you.id });
    expect(host!.room.players).toHaveLength(2);
    host!.say({ t: 'kick', id: guest!.room.you.id });
    expect(guest!.all('left')).toEqual([{ t: 'left', reason: 'kicked' }]);
    expect(guest!.conn.seat).toBeUndefined();
  });
});

describe('drawing', () => {
  it('draws all 90 numbers once and never reveals what is left', () => {
    const [host] = table('A');
    host!.say({ t: 'start' });
    drawUntil(host!, () => host!.room.drawn.length === 90);
    expect([...host!.room.drawn].sort((a, b) => a - b)).toEqual(Array.from({ length: 90 }, (_, i) => i + 1));
    draw(host!);
    expect(host!.room.drawn).toHaveLength(90);
    expect(JSON.stringify(host!.log)).not.toContain('bag');
  });

  it('ignores a double tap', () => {
    const [host] = table('A');
    host!.say({ t: 'start' });
    draw(host!);
    host!.say({ t: 'draw' }).say({ t: 'draw' });
    expect(host!.room.drawn).toHaveLength(1);
  });

  it('draws by itself at the chosen pace, and stops when told', () => {
    const [host, guest] = table('A', 'B');
    host!.say({ t: 'start' }).say({ t: 'auto', on: true, intervalMs: 4_000 });
    vi.advanceTimersByTime(DRAW_HOLD_MS + 4_000 * 3 + 10);
    expect(guest!.room.drawn).toHaveLength(4);
    host!.say({ t: 'auto', on: false, intervalMs: 4_000 });
    vi.advanceTimersByTime(60_000);
    expect(guest!.room.drawn).toHaveLength(4);
    host!.say({ t: 'auto', on: true, intervalMs: 1 });
    expect(guest!.room.intervalMs).toBe(3_000);
  });
});

describe('automatic drawing after a win', () => {
  function winWhileDrawing() {
    const [a, b] = table('A', 'B');
    a!.say({ t: 'start' });
    drawUntil(a!, () => b!.rows() >= 1);
    b!.markAll();
    a!.say({ t: 'auto', on: true, intervalMs: 3_000 });
    b!.say({ t: 'claim', prize: 'cinko1' });
    expect(a!.all('win')).toHaveLength(1);
    return { a: a!, before: a!.room.drawn.length };
  }

  it('goes on after the pause, however many emojis are sent', () => {
    const { a, before } = winWhileDrawing();
    for (let ms = 0; ms < WIN_HOLD_MS - 200; ms += 100) {
      vi.advanceTimersByTime(100);
      a.say({ t: 'react', emoji: '🎉' });
    }
    expect(a.all('state').at(-1)!.room.drawn).toHaveLength(before);
    vi.advanceTimersByTime(200);
    expect(a.room.drawn).toHaveLength(before + 1);
    vi.advanceTimersByTime(3_000);
    expect(a.room.drawn).toHaveLength(before + 2);
  });

  it('goes on when the timer fires a moment early', () => {
    const { a, before } = winWhileDrawing();
    vi.setSystemTime(Date.now() - 2);
    vi.advanceTimersByTime(WIN_HOLD_MS + 10);
    expect(a.room.drawn).toHaveLength(before + 1);
  });
});

describe('claims', () => {
  it('accepts only drawn numbers that are on the card', () => {
    const [host] = table('A');
    host!.say({ t: 'start' });
    draw(host!);
    const { drawn, you } = host!.room;
    for (let n = 1; n <= 90; n++) host!.say({ t: 'mark', card: 0, n });
    expect(host!.room.you.marks[0]).toEqual(gridNumbers(you.cards[0]!.grid).filter((n) => drawn.includes(n)));
  });

  it('punishes a false claim with a short lock and tells the table', () => {
    const [host, guest] = table('A', 'B');
    host!.say({ t: 'start' });
    guest!.say({ t: 'claim', prize: 'cinko1' });
    expect(host!.all('false-claim')).toHaveLength(1);
    guest!.say({ t: 'claim', prize: 'cinko1' });
    expect(guest!.log.at(-1)).toEqual({ t: 'error', code: 'locked' });
    vi.advanceTimersByTime(FALSE_CLAIM_LOCK_MS);
    guest!.say({ t: 'claim', prize: 'cinko1' });
    expect(host!.all('false-claim')).toHaveLength(2);
  });

  it('needs the numbers to be marked, not just drawn', () => {
    const [host] = table('A');
    host!.say({ t: 'start' });
    drawUntil(host!, () => host!.rows() >= 1);
    host!.say({ t: 'claim', prize: 'cinko1' });
    expect(host!.all('win')).toHaveLength(0);
    vi.advanceTimersByTime(FALSE_CLAIM_LOCK_MS);
    host!.markAll().say({ t: 'claim', prize: 'cinko1' });
    expect(host!.all('win')).toHaveLength(1);
  });

  it('shares a prize until the next draw, then closes it', () => {
    const [a, b, c] = table('A', 'B', 'C');
    a!.say({ t: 'start' });
    drawUntil(a!, () => a!.rows() >= 1 && b!.rows() >= 1 && c!.rows() >= 1);
    for (const p of [a!, b!, c!]) p.markAll();
    a!.say({ t: 'claim', prize: 'cinko1' }).say({ t: 'claim', prize: 'cinko1' });
    a!.say({ t: 'draw' }); // held back: the others get their chance
    b!.say({ t: 'claim', prize: 'cinko1' });
    expect(a!.room.prizes.cinko1.winners.map((w) => w.name)).toEqual(['A', 'B']);
    vi.advanceTimersByTime(WIN_HOLD_MS);
    a!.say({ t: 'draw' });
    c!.say({ t: 'claim', prize: 'cinko1' });
    expect(c!.log.at(-1)).toEqual({ t: 'error', code: 'prize-closed' });
    expect(a!.room.prizes.cinko1).toMatchObject({ open: false, winners: { length: 2 } });
    expect(c!.room.you.lockedMs).toBe(0);
  });

  it('ends with Tombala and can be played again', () => {
    const [a, b] = table('A', 'B');
    a!.say({ t: 'start' });
    drawUntil(a!, () => a!.rows() === 3);
    a!.markAll().say({ t: 'claim', prize: 'tombala' });
    expect(a!.room.phase).toBe('playing');
    vi.advanceTimersByTime(WIN_HOLD_MS);
    expect(b!.room.phase).toBe('finished');
    expect(b!.room.players[0]!.tombalas).toBe(1);
    const late = new Client(lobby).say({ t: 'join', code: a!.session.code, name: 'Geç' });
    expect(late.room.you).toMatchObject({ spectator: true, cards: [] });
    a!.say({ t: 'again' });
    expect(late.room).toMatchObject({ phase: 'lobby', round: 2, drawn: [], you: { spectator: false } });
    expect(late.room.you.cards).toHaveLength(1);
  });
});

describe('card colours', () => {
  const colors = (c: Client) => c.room.you.cards.map((card) => card.color);

  it('gives a hand six different hues, and a swapped card a new colour', () => {
    const [a] = table('A');
    a!.say({ t: 'stakes', stakes: { price: 1, cinko1: 20, cinko2: 30 } });
    for (let i = 0; i < 50; i++) {
      a!.say({ t: 'cards', count: 6 });
      const before = colors(a!);
      expect(new Set(before.map((c) => c % 6)).size).toBe(6);
      a!.say({ t: 'reroll' });
      const after = colors(a!);
      expect(new Set(after.map((c) => c % 6)).size).toBe(6);
      after.forEach((c, j) => expect(c).not.toBe(before[j]));
      a!.say({ t: 'cards', count: 0 });
    }
  });

  it('repeats no colour at the table for the first twelve cards, in every round', () => {
    const players = table(...'ABCDEFGHIJKL');
    const all = () => new Set(players.map((p) => colors(p)[0])).size;
    expect(all()).toBe(12);
    players[0]!.say({ t: 'start' }).say({ t: 'cancel' });
    expect(all()).toBe(12);
  });
});

describe('stakes', () => {
  const stakes = { price: 10, cinko1: 20, cinko2: 30 };
  function stakedTable(counts: number[]) {
    const players = table(...counts.map((_, i) => 'ABCDE'[i]!));
    players[0]!.say({ t: 'stakes', stakes });
    players.forEach((p, i) => p.say({ t: 'cards', count: counts[i]! }));
    return players;
  }
  const paidAndWon = (c: Client) => Object.fromEntries(c.room.ledger.map((r) => [r.name, [r.paid, r.won]]));

  it('charges only for bought cards, and those without watch', () => {
    const [a, b, c] = stakedTable([1, 6, 0]);
    expect(a!.room).toMatchObject({ stakes, pot: 7_000, ledger: [] });
    a!.say({ t: 'start' });
    expect(a!.room.pot).toBe(7_000);
    expect(b!.room.you.cards).toHaveLength(6);
    expect(c!.room.you).toMatchObject({ spectator: true, cards: [] });
    expect(a!.room.prizes).toMatchObject({ cinko1: { amount: 1_400 }, cinko2: { amount: 2_100 }, tombala: { amount: 3_500 } });
    b!.say({ t: 'cards', count: 1 }).say({ t: 'stakes', stakes: null });
    expect(b!.room).toMatchObject({ stakes, pot: 7_000 });
  });

  it('needs two buyers, a host and sensible terms', () => {
    const [a, b] = stakedTable([2, 0]);
    a!.say({ t: 'start' });
    expect(a!.room.phase).toBe('lobby');
    b!.say({ t: 'stakes', stakes: null }).say({ t: 'cards', count: 7 }).say({ t: 'cards', count: -1 });
    for (const bad of [{ ...stakes, price: 0 }, { ...stakes, price: 1.5 }, { ...stakes, cinko1: 70 }, { price: 5 }, 'x', undefined]) {
      a!.say({ t: 'stakes', stakes: bad } as ClientMessage);
    }
    expect(a!.room).toMatchObject({ stakes, pot: 2_000 });
  });

  it('hands cards back when the terms change', () => {
    const [a, b] = stakedTable([2, 3]);
    a!.say({ t: 'stakes', stakes: { ...stakes, price: 50 } });
    expect(b!.room).toMatchObject({ pot: 0, you: { cards: [] } });
    a!.say({ t: 'stakes', stakes: null });
    expect(b!.room.you.cards).toHaveLength(1);
  });

  it('pays out, splits ties, and keeps the accounts over rounds', () => {
    const [a, b, c] = stakedTable([1, 1, 1]);
    a!.say({ t: 'start' });
    drawUntil(a!, () => [a!, b!, c!].every((p) => p.rows() === 3));
    for (const p of [a!, b!, c!]) p.markAll().say({ t: 'claim', prize: 'cinko1' });
    a!.say({ t: 'claim', prize: 'cinko2' }).say({ t: 'claim', prize: 'tombala' });
    b!.say({ t: 'claim', prize: 'tombala' });
    c!.say({ t: 'leave' });
    vi.advanceTimersByTime(WIN_HOLD_MS);
    // Pot 30: Çinkos 6 and 9, Tombala 15.
    expect(paidAndWon(a!)).toEqual({ A: [1_000, 200 + 900 + 750], B: [1_000, 200 + 750], C: [1_000, 200] });
    a!.say({ t: 'again' });
    expect(a!.room).toMatchObject({ pot: 0, stakes, you: { cards: [] } });
    for (const p of [a!, b!]) p.say({ t: 'cards', count: 2 });
    a!.say({ t: 'start' }).say({ t: 'cancel' });
    expect(a!.room.phase).toBe('lobby');
    expect(paidAndWon(b!).B).toEqual([1_000, 950]);
    // Someone new cannot be mistaken for C.
    const d = new Client(lobby).say({ t: 'join', code: a!.session.code, name: 'C' });
    expect(d.room.players.at(-1)!.name).toBe('C 2');
  });

  it('adds an unclaimed Çinko to Tombala', () => {
    const [a, b] = stakedTable([1, 1]);
    a!.say({ t: 'start' });
    drawUntil(a!, () => b!.rows() === 3);
    b!.markAll().say({ t: 'claim', prize: 'tombala' });
    vi.advanceTimersByTime(WIN_HOLD_MS);
    expect(a!.room.prizes).toMatchObject({ cinko1: { amount: 0 }, cinko2: { amount: 0 }, tombala: { amount: 2_000, shares: [2_000] } });
    expect(paidAndWon(a!)).toEqual({ A: [1_000, 0], B: [1_000, 2_000] });
  });
});

describe('chat', () => {
  it('reaches the whole table, and people who join later', () => {
    const [a, b] = table('Ayşe', 'B');
    a!.say({ t: 'chat', text: '  Selam\n millet! ' }).say({ t: 'chat', text: '   ' });
    expect(b!.all('chat').map((m) => m.message)).toMatchObject([{ id: 1, name: 'Ayşe', text: 'Selam millet!' }]);
    const late = new Client(lobby).say({ t: 'join', code: a!.session.code, name: 'Geç' });
    expect(late.session.chat).toEqual([a!.all('chat')[0]!.message]);
    const other = table('X')[0]!;
    expect(other.session.chat).toEqual([]);
  });

  it('keeps a limited history and slows down floods', () => {
    const [a] = table('A');
    for (let i = 0; i < 20; i++) a!.say({ t: 'chat', text: `${i}` });
    expect(a!.all('chat')).toHaveLength(6);
    expect(a!.log.at(-1)).toEqual({ t: 'error', code: 'slow-down' });
    for (let i = 0; i < CHAT_HISTORY + 5; i++) {
      vi.advanceTimersByTime(1_000);
      a!.say({ t: 'chat', text: `n${i}` });
    }
    const late = new Client(lobby).say({ t: 'join', code: a!.session.code, name: 'B' });
    expect(late.session.chat).toHaveLength(CHAT_HISTORY);
    expect(late.session.chat.at(-1)!.text).toBe(`n${CHAT_HISTORY + 4}`);
  });

  it('cleans text but keeps combined emojis', () => {
    expect(cleanChat('👨\u200d👩\u200d👧 ab\u202ecd\u0000')).toBe('👨\u200d👩\u200d👧 ab cd');
    expect(cleanChat('\u200d\u200b')).toBe('');
    expect(cleanChat('ş'.repeat(500))).toHaveLength(200);
    expect(cleanChat({})).toBe('');
  });
});

describe('connections', () => {
  it('gives a returning player their seat, cards and marks', () => {
    const [a, b] = table('A', 'B');
    a!.say({ t: 'start' });
    drawUntil(a!, () => b!.rows() >= 1);
    const before = b!.markAll().room.you;
    lobby.closed(b!.conn);
    expect(a!.room.players[1]!.online).toBe(false);
    const again = new Client(lobby).say({ t: 'resume', code: b!.session.code, token: b!.session.token });
    expect(again.room.you).toEqual(before);
    expect(a!.room.players[1]!.online).toBe(true);
  });

  it('moves the seat when a second tab opens', () => {
    const [a] = table('A');
    const tab = new Client(lobby).say({ t: 'resume', ...pick(a!) });
    expect(a!.wasReplaced).toBe(true);
    lobby.closed(a!.conn);
    expect(tab.room.players[0]!.online).toBe(true);
  });

  it('hands over hosting when the host stays away', () => {
    const [a, b] = table('A', 'B');
    lobby.closed(a!.conn);
    lobby.sweep();
    expect(b!.room.hostId).not.toBe(b!.room.you.id);
    vi.advanceTimersByTime(HOST_GRACE_MS + 1);
    lobby.sweep();
    expect(b!.room.hostId).toBe(b!.room.you.id);
    vi.advanceTimersByTime(SEAT_GRACE_MS);
    lobby.sweep();
    expect(b!.room.players).toHaveLength(1);
  });

  it('stops auto-draw when nobody is watching, and forgets empty rooms', () => {
    const [a] = table('A');
    a!.say({ t: 'start' }).say({ t: 'auto', on: true, intervalMs: 3_000 });
    const room = [...lobby.rooms.values()][0]!;
    lobby.closed(a!.conn);
    vi.advanceTimersByTime(60_000);
    expect(room.drawn).toHaveLength(0);
    vi.advanceTimersByTime(31 * 60_000);
    lobby.sweep();
    expect(lobby.rooms.size).toBe(0);
  });

  it('rejects a stale session and limits reactions', () => {
    expect(new Client(lobby).say({ t: 'resume', code: 'BBBB', token: 'x' }).log).toEqual([{ t: 'error', code: 'session-expired' }]);
    const [a] = table('A');
    for (let i = 0; i < 20; i++) a!.say({ t: 'react', emoji: '🎉' });
    a!.say({ t: 'react', emoji: '<b>' });
    expect(a!.all('react')).toHaveLength(5);
  });
});

const pick = (c: Client) => ({ code: c.session.code, token: c.session.token });
