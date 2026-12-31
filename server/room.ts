import { randomBytes, randomInt } from 'node:crypto';
import {
  CARD_COLORS,
  CARD_HUES,
  type Card,
  type ChatMessage,
  type ClientMessage,
  EMOJIS,
  type ErrorCode,
  MAX_CARDS,
  MAX_INTERVAL_MS,
  MAX_NUMBER,
  MIN_BUYERS,
  MIN_INTERVAL_MS,
  NUMBERS_PER_CARD,
  type Phase,
  PRIZES,
  type Prize,
  type PrizeView,
  ROWS_NEEDED,
  type RoomView,
  type ServerMessage,
  type Stakes,
  type WinnerAmounts,
  type Winner,
} from '../shared/protocol.ts';
import { completedRows, generateGrid, gridNumbers, range, shuffle } from './cards.ts';
import { cleanChat, TokenBucket } from './text.ts';
import { Accounts, parseStakes, settle, splitPot } from './stakes.ts';

export const MAX_PLAYERS = 60;
/** Shortest gap between two draws, so each number gets its moment. */
export const DRAW_HOLD_MS = 1_500;
/** Pause after a win, in which others who completed on the same number can still claim. */
export const WIN_HOLD_MS = 8_000;
export const FALSE_CLAIM_LOCK_MS = 8_000;
/** How long the host may be gone before someone else takes over. */
export const HOST_GRACE_MS = 20_000;
/** How long a disconnected player keeps a seat outside a running game. */
export const SEAT_GRACE_MS = 120_000;
/** Messages kept for people who join or come back. */
export const CHAT_HISTORY = 50;
const STATE_THROTTLE_MS = 60;

export type Send = (msg: ServerMessage) => void;

interface Player {
  id: string;
  token: string;
  name: string;
  color: number;
  send: Send | null;
  offlineSince: number;
  spectator: boolean;
  cards: Card[];
  marks: Set<number>[];
  lockedUntil: number;
  tombalas: number;
  reactions: TokenBucket;
  messages: TokenBucket;
}

interface PrizeState {
  winners: Winner[];
  /** Number of balls drawn when it was first won; ties are accepted until the next draw. */
  wonAt: number | null;
}

const freshPrizes = (): Record<Prize, PrizeState> => ({
  cinko1: { winners: [], wonAt: null },
  cinko2: { winners: [], wonAt: null },
  tombala: { winners: [], wonAt: null },
});

export class Room {
  readonly code: string;
  readonly players = new Map<string, Player>();
  phase: Phase = 'lobby';
  round = 1;
  hostId = '';
  /** Numbers still in the bag, already in draw order. Never leaves the server. */
  private bag: number[] = [];
  drawn: number[] = [];
  private prizes = freshPrizes();
  private stakes: Stakes | null = null;
  /** Fixed when the game starts, so it survives buyers leaving. In kuruş. */
  private pot = 0;
  /** What each buyer paid this round, to refund a cancelled game. */
  private purchases: { player: Player; paid: number }[] = [];
  private readonly accounts = new Accounts();
  private chat: ChatMessage[] = [];
  private nextChatId = 1;
  auto = false;
  intervalMs = 5_000;
  private holdUntil = 0;
  private nextDrawAt: number | null = null;
  private gameTimer: NodeJS.Timeout | undefined;
  private stateTimer: NodeJS.Timeout | undefined;
  lastActive = Date.now();

  constructor(code: string) {
    this.code = code;
  }

  // ---- Coming and going ----------------------------------------------------

  /** Returns the new player, or null when the room is full. */
  join(rawName: string, send: Send): Player | null {
    if (this.players.size >= MAX_PLAYERS) return null;
    const used = new Set([...this.players.values()].map((p) => p.color));
    const color = range(0, CARD_COLORS - 1).find((c) => !used.has(c)) ?? randomInt(CARD_COLORS);
    const player: Player = {
      id: randomBytes(6).toString('base64url'),
      token: randomBytes(18).toString('base64url'),
      name: this.uniqueName(rawName),
      color,
      send,
      offlineSince: 0,
      spectator: this.phase !== 'lobby',
      cards: [],
      marks: [],
      lockedUntil: 0,
      tombalas: 0,
      reactions: new TokenBucket(5, 2),
      messages: new TokenBucket(6, 1),
    };
    if (!player.spectator) this.deal(player, this.freeCards());
    this.players.set(player.id, player);
    if (!this.hostId) this.hostId = player.id;
    send({ t: 'joined', code: this.code, token: player.token, chat: this.chat });
    this.pushState();
    return player;
  }

  findByToken(token: string): Player | undefined {
    return [...this.players.values()].find((p) => p.token === token);
  }

  resume(player: Player, send: Send) {
    player.send = send;
    player.offlineSince = 0;
    send({ t: 'joined', code: this.code, token: player.token, chat: this.chat });
    if (!this.players.get(this.hostId)?.send) this.sweep(Date.now());
    this.pushState();
  }

  disconnect(player: Player) {
    player.send = null;
    player.offlineSince = Date.now();
    if (!this.hasAudience()) this.setAuto(false, this.intervalMs);
    this.pushState();
  }

  remove(player: Player, reason: 'left' | 'kicked') {
    if (!this.players.delete(player.id)) return;
    player.send?.({ t: 'left', reason });
    player.send = null;
    if (this.hostId === player.id) this.passHost();
    if (!this.hasAudience()) this.setAuto(false, this.intervalMs);
    this.pushState();
  }

  /** Periodic housekeeping: replace an absent host and free abandoned seats. */
  sweep(now: number) {
    if (this.phase !== 'playing') {
      for (const p of [...this.players.values()]) {
        if (!p.send && now - p.offlineSince > SEAT_GRACE_MS) this.remove(p, 'left');
      }
    }
    const host = this.players.get(this.hostId);
    if (!host || (!host.send && now - host.offlineSince > HOST_GRACE_MS)) {
      this.passHost();
      this.pushState();
    }
  }

  hasAudience(): boolean {
    return [...this.players.values()].some((p) => p.send);
  }

  dispose() {
    clearTimeout(this.gameTimer);
    clearTimeout(this.stateTimer);
  }

  private passHost() {
    const next = [...this.players.values()].find((p) => p.send);
    if (next) this.hostId = next.id;
    else if (!this.players.has(this.hostId)) this.hostId = this.players.keys().next().value ?? '';
  }

  private uniqueName(name: string): string {
    // Names in the accounts stay reserved, so a line there always means one person.
    const names = [...this.accounts.names(), ...[...this.players.values()].map((p) => p.name)];
    const taken = new Set(names.map((n) => n.toLocaleLowerCase('tr')));
    let candidate = name;
    for (let i = 2; taken.has(candidate.toLocaleLowerCase('tr')); i++) candidate = `${name} ${i}`;
    return candidate;
  }

  // ---- Messages ------------------------------------------------------------

  handle(player: Player, msg: ClientMessage) {
    this.lastActive = Date.now();
    const isHost = player.id === this.hostId;
    switch (msg.t) {
      case 'leave':
        return this.remove(player, 'left');
      case 'stakes':
        if (isHost && this.phase === 'lobby') this.setStakes(msg.stakes);
        return;
      case 'cards':
        if (this.phase !== 'lobby' || !this.stakes) return;
        if (!Number.isInteger(msg.count) || msg.count < 0 || msg.count > MAX_CARDS) return;
        this.deal(player, msg.count);
        return this.pushState();
      case 'reroll':
        if (this.phase !== 'lobby') return;
        this.deal(player, player.cards.length, true);
        return this.pushState();
      case 'start':
        if (isHost && this.phase === 'lobby') this.start();
        return;
      case 'draw':
        if (isHost && !this.auto) this.draw();
        return;
      case 'auto':
        if (isHost && typeof msg.on === 'boolean' && Number.isFinite(msg.intervalMs)) this.setAuto(msg.on, msg.intervalMs);
        return;
      case 'mark':
        return this.mark(player, msg.card, msg.n);
      case 'claim':
        if (PRIZES.includes(msg.prize)) this.claim(player, msg.prize);
        return;
      case 'react':
        return this.react(player, msg.emoji);
      case 'chat':
        return this.say(player, msg.text);
      case 'kick': {
        const target = this.players.get(String(msg.id));
        if (isHost && target && target !== player) this.remove(target, 'kicked');
        return;
      }
      case 'again':
        if (isHost && this.phase === 'finished') this.toLobby();
        return;
      case 'cancel':
        if (isHost) this.cancel();
        return;
    }
  }

  // ---- The game ------------------------------------------------------------

  private deal(player: Player, count: number, fresh = false) {
    const before = player.cards;
    const hand = fresh ? [] : before.slice(0, count);
    while (hand.length < count) {
      hand.push({ color: this.cardColor(player, hand, before[hand.length]?.color), grid: generateGrid() });
    }
    player.cards = hand;
    player.marks = player.cards.map(() => new Set<number>());
  }

  /** One card for everyone when playing for fun; with money, cards are only ever bought. */
  private freeCards(): number {
    return this.stakes ? 0 : 1;
  }

  /** New terms: nobody is held to cards they took under the old ones. */
  private setStakes(raw: unknown) {
    const stakes = raw === null ? null : parseStakes(raw);
    if (raw !== null && !stakes) return;
    if (JSON.stringify(stakes) === JSON.stringify(this.stakes)) return;
    this.stakes = stakes;
    for (const p of this.players.values()) this.deal(p, this.freeCards());
    this.broadcast({ t: 'stakes-changed', staked: stakes !== null });
    this.pushState();
  }

  private priceOf(player: Player): number {
    return this.stakes ? player.cards.length * this.stakes.price * 100 : 0;
  }

  /**
   * A colour that stands apart from the rest of the hand, differs from the card it
   * replaces, and is as rare as possible at the table, in that order.
   */
  private cardColor(player: Player, hand: Card[], replaced: number | undefined): number {
    const others = [...this.players.values()].filter((p) => p !== player).flatMap((p) => p.cards);
    const cost = (color: number) =>
      hand.filter((c) => c.color % CARD_HUES === color % CARD_HUES).length * 1_000_000 +
      (color === replaced ? 10_000 : 0) +
      others.filter((c) => c.color === color).length;
    const costs = range(0, CARD_COLORS - 1).map(cost);
    const cheapest = Math.min(...costs);
    const best = range(0, CARD_COLORS - 1).filter((c) => costs[c] === cheapest);
    return best[randomInt(best.length)]!;
  }

  private start() {
    const buyers = [...this.players.values()].filter((p) => p.cards.length);
    if (this.stakes && buyers.length < MIN_BUYERS) return;
    for (const p of this.players.values()) p.spectator = !p.cards.length;
    this.purchases = this.stakes ? buyers.map((player) => ({ player, paid: this.priceOf(player) })) : [];
    for (const { player, paid } of this.purchases) this.accounts.add(player, { paid });
    this.pot = this.purchases.reduce((sum, p) => sum + p.paid, 0);
    this.phase = 'playing';
    this.bag = shuffle(range(1, MAX_NUMBER));
    this.drawn = [];
    this.prizes = freshPrizes();
    this.holdUntil = Date.now() + DRAW_HOLD_MS;
    this.reschedule();
    this.pushState();
  }

  /** Calls the game off and takes the round's payments back out of the accounts. */
  private cancel() {
    if (this.phase !== 'playing' || this.prizes.tombala.winners.length) return;
    for (const { player, paid } of this.purchases) this.accounts.add(player, { paid: -paid });
    this.broadcast({ t: 'cancelled', refunded: this.pot > 0 });
    this.toLobby();
  }

  private toLobby() {
    clearTimeout(this.gameTimer);
    this.phase = 'lobby';
    this.round++;
    this.drawn = [];
    this.prizes = freshPrizes();
    this.pot = 0;
    this.purchases = [];
    this.auto = false;
    this.nextDrawAt = null;
    for (const p of this.players.values()) p.cards = [];
    for (const p of this.players.values()) {
      p.spectator = false;
      p.lockedUntil = 0;
      this.deal(p, this.freeCards(), true);
    }
    this.pushState();
  }

  draw() {
    if (this.phase !== 'playing' || this.prizes.tombala.winners.length) return;
    const now = Date.now();
    if (now < this.holdUntil) {
      // Timers can fire a moment early. Without a new one, automatic drawing would stop for good.
      if (this.auto) this.reschedule(0);
      return;
    }
    if (!this.bag.length) return;
    this.drawn.push(this.bag.pop()!);
    this.holdUntil = now + DRAW_HOLD_MS;
    this.reschedule();
    this.flushState();
  }

  setAuto(on: boolean, intervalMs: number) {
    this.intervalMs = Math.round(Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, intervalMs)));
    const starting = on && !this.auto;
    this.auto = on && this.phase === 'playing';
    // Switching it on should visibly do something, so the first number comes quickly.
    this.reschedule(starting ? 0 : this.intervalMs);
    this.pushState();
  }

  /** Arms the one timer that moves the game along: the next draw, or the end. */
  private reschedule(delay = this.intervalMs) {
    clearTimeout(this.gameTimer);
    this.nextDrawAt = null;
    if (this.phase !== 'playing') return;
    const now = Date.now();
    if (this.prizes.tombala.winners.length) {
      this.gameTimer = setTimeout(() => this.finish(), Math.max(0, this.holdUntil - now));
    } else if (this.auto && this.bag.length) {
      this.nextDrawAt = Math.max(now + delay, this.holdUntil);
      this.gameTimer = setTimeout(() => this.draw(), this.nextDrawAt - now);
    }
  }

  private finish() {
    const shares = this.shares();
    for (const prize of PRIZES) {
      this.prizes[prize].winners.forEach((w, i) =>
        this.accounts.add({ id: w.playerId, name: w.name, color: w.color }, { won: shares[prize][i]! }),
      );
    }
    this.phase = 'finished';
    this.auto = false;
    this.nextDrawAt = null;
    this.flushState();
  }

  private mark(player: Player, cardIndex: number, n: number) {
    const card = player.cards[cardIndex];
    const marks = player.marks[cardIndex];
    if (this.phase !== 'playing' || !card || !marks || marks.has(n)) return;
    // Only numbers that really came out can be covered.
    if (!this.drawn.includes(n) || !gridNumbers(card.grid).includes(n)) return;
    marks.add(n);
    this.pushState();
  }

  private isOpen(prize: Prize): boolean {
    const { winners, wonAt } = this.prizes[prize];
    return this.phase === 'playing' && (!winners.length || wonAt === this.drawn.length);
  }

  private claim(player: Player, prize: Prize) {
    if (this.phase !== 'playing' || player.spectator) return;
    const now = Date.now();
    const state = this.prizes[prize];
    if (state.winners.some((w) => w.playerId === player.id)) return;
    if (now < player.lockedUntil) return this.error(player, 'locked');
    if (!this.isOpen(prize)) return this.error(player, 'prize-closed');

    const index = player.cards.findIndex(
      (card, i) => completedRows(card.grid, player.marks[i]!) >= ROWS_NEEDED[prize],
    );
    if (index < 0) {
      player.lockedUntil = now + FALSE_CLAIM_LOCK_MS;
      this.broadcast({ t: 'false-claim', prize, playerId: player.id, name: player.name });
      return this.pushState();
    }

    const first = !state.winners.length;
    state.winners.push({
      playerId: player.id,
      name: player.name,
      color: player.color,
      card: player.cards[index]!,
      marks: [...player.marks[index]!],
    });
    if (first) {
      state.wonAt = this.drawn.length;
      this.holdUntil = Math.max(this.holdUntil, now + WIN_HOLD_MS);
      this.reschedule();
    }
    if (prize === 'tombala') player.tombalas++;
    this.broadcast({ t: 'win', prize, playerId: player.id, name: player.name });
    this.flushState();
  }

  private react(player: Player, emoji: string) {
    if (!(EMOJIS as readonly string[]).includes(emoji)) return;
    if (!player.reactions.take()) return;
    this.broadcast({ t: 'react', playerId: player.id, name: player.name, color: player.color, emoji });
  }

  /** What every winner so far would get if the game ended now. */
  private shares(): WinnerAmounts {
    if (!this.stakes) return { cinko1: [], cinko2: [], tombala: [] };
    const count = (prize: Prize) => this.prizes[prize].winners.length;
    return settle(this.pot, this.stakes, { cinko1: count('cinko1'), cinko2: count('cinko2'), tombala: count('tombala') });
  }

  private say(player: Player, raw: unknown) {
    const text = cleanChat(raw);
    if (!text) return;
    if (!player.messages.take()) return this.error(player, 'slow-down');
    const message = { id: this.nextChatId++, playerId: player.id, name: player.name, color: player.color, text };
    this.chat = [...this.chat.slice(1 - CHAT_HISTORY), message];
    this.broadcast({ t: 'chat', message });
  }

  // ---- Output --------------------------------------------------------------

  private error(player: Player, code: ErrorCode) {
    player.send?.({ t: 'error', code });
  }

  private broadcast(msg: ServerMessage) {
    for (const p of this.players.values()) p.send?.(msg);
  }

  /** Coalesces bursts (everyone marking the same number) into one update. */
  private pushState() {
    this.stateTimer ??= setTimeout(() => this.flushState(), STATE_THROTTLE_MS);
  }

  private flushState() {
    clearTimeout(this.stateTimer);
    this.stateTimer = undefined;
    const shared = this.sharedView();
    for (const p of this.players.values()) p.send?.({ t: 'state', room: { ...shared, you: this.selfView(p) } });
  }

  private sharedView(): Omit<RoomView, 'you'> {
    const now = Date.now();
    const shares = this.shares();
    const amounts = this.stakes ? splitPot(this.pot, this.stakes) : { cinko1: 0, cinko2: 0, tombala: 0 };
    const prize = (id: Prize): PrizeView => ({
      winners: this.prizes[id].winners,
      open: this.isOpen(id),
      // Until the end, show the plain split: an unclaimed Çinko can still be won.
      amount: this.phase === 'finished' && this.stakes ? shares[id].reduce((a, b) => a + b, 0) : amounts[id],
      shares: shares[id],
    });
    // Before the start the pot is what has been bought so far.
    const pot =
      this.phase === 'lobby' ? [...this.players.values()].reduce((sum, p) => sum + this.priceOf(p), 0) : this.pot;
    return {
      code: this.code,
      phase: this.phase,
      round: this.round,
      hostId: this.hostId,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        online: p.send !== null,
        spectator: p.spectator,
        cardCount: p.cards.length,
        left: NUMBERS_PER_CARD - Math.max(0, ...p.marks.map((m) => m.size)),
        tombalas: p.tombalas,
      })),
      stakes: this.stakes,
      pot,
      ledger: this.phase === 'playing' ? [] : this.accounts.view(),
      drawn: this.drawn,
      auto: this.auto,
      intervalMs: this.intervalMs,
      holdMs: Math.max(0, this.holdUntil - now),
      nextDrawMs: this.nextDrawAt === null ? null : Math.max(0, this.nextDrawAt - now),
      prizes: { cinko1: prize('cinko1'), cinko2: prize('cinko2'), tombala: prize('tombala') },
    };
  }

  private selfView(p: Player): RoomView['you'] {
    return {
      id: p.id,
      cards: p.cards,
      marks: p.marks.map((m) => [...m]),
      spectator: p.spectator,
      lockedMs: Math.max(0, p.lockedUntil - Date.now()),
    };
  }
}

export type { Player };
