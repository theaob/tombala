/** Everything the browser and the server say to each other over the WebSocket. */

export const MAX_NUMBER = 90;
export const ROWS = 3;
export const COLS = 9;
export const NUMBERS_PER_ROW = 5;
export const NUMBERS_PER_CARD = ROWS * NUMBERS_PER_ROW;
/** Cards one player can buy in a staked room; without money everyone has exactly one. */
export const MAX_CARDS = 6;
/** In whole lira. All other amounts are in kuruş. */
export const MAX_CARD_PRICE = 10_000;
export const MIN_BUYERS = 2;
export const MAX_NAME_LENGTH = 16;
export const MAX_CHAT_LENGTH = 200;
/**
 * Six clearly different hues, each in two shades: colours n and n + 6 are related.
 * The colours themselves are .c0 to .c11 in style.css.
 */
export const CARD_HUES = 6;
export const CARD_COLORS = CARD_HUES * 2;

export const CODE_LENGTH = 4;
/** No vowels (so no accidental words) and nothing that looks like something else. */
export const CODE_ALPHABET = 'BCDFGHJKLMNPRSTVYZ';

export const MIN_INTERVAL_MS = 3_000;
export const MAX_INTERVAL_MS = 15_000;

export const EMOJIS = [
  '😂', '👏', '🎉', '💩', '👎🏻', '🤮', '😱', '😭',
  '🔥', '🤡', '🤞', '😡', '🥳', '❤️', '🙄', '😴',
] as const;

/** 3 rows of 9 columns; null is a blank square. */
export type Grid = (number | null)[][];

export interface Card {
  color: number;
  grid: Grid;
}

export type Phase = 'lobby' | 'playing' | 'finished';

export const PRIZES = ['cinko1', 'cinko2', 'tombala'] as const;
export type Prize = (typeof PRIZES)[number];
/** Completed rows, on one card, that each prize needs. */
export const ROWS_NEEDED: Record<Prize, number> = { cinko1: 1, cinko2: 2, tombala: 3 };

export interface Stakes {
  /** Price of one card, in whole lira. */
  price: number;
  /** Percentages of the pot; Tombala gets the rest. */
  cinko1: number;
  cinko2: number;
}

/** One player's money in this room, over all rounds, in kuruş. */
export interface Ledger {
  id: string;
  name: string;
  color: number;
  paid: number;
  won: number;
}

/** Per prize, what each winner gets, in the order of the winners. */
export type WinnerAmounts = Record<Prize, number[]>;

export interface Winner {
  playerId: string;
  name: string;
  color: number;
  card: Card;
  marks: number[];
}

export interface PrizeView {
  winners: Winner[];
  /** True while a (further) claim is still accepted. */
  open: boolean;
  /** What this prize pays in total, in kuruş; 0 without stakes. */
  amount: number;
  /** Each winner's share, final once the game is finished. */
  shares: number[];
}

export interface PlayerView {
  id: string;
  name: string;
  color: number;
  online: boolean;
  /** Joined mid-game or bought no card: watches until the next round. */
  spectator: boolean;
  cardCount: number;
  /** Numbers still missing on their best card, going by what they have marked. */
  left: number;
  tombalas: number;
}

export interface SelfView {
  id: string;
  cards: Card[];
  /** Marked numbers, one list per card. */
  marks: number[][];
  spectator: boolean;
  /** Remaining penalty after a false claim. */
  lockedMs: number;
}

export interface ChatMessage {
  /** Counts up within a room. */
  id: number;
  playerId: string;
  name: string;
  color: number;
  text: string;
}

export interface RoomView {
  code: string;
  phase: Phase;
  round: number;
  hostId: string;
  players: PlayerView[];
  /** Null when the room plays for fun. */
  stakes: Stakes | null;
  /** Everything paid for this round, in kuruş. */
  pot: number;
  /** Left empty while a game is running. */
  ledger: Ledger[];
  drawn: number[];
  auto: boolean;
  intervalMs: number;
  /** Until this has passed no number can be drawn (animation, celebration). */
  holdMs: number;
  /** Time to the next automatic draw, or null. */
  nextDrawMs: number | null;
  prizes: Record<Prize, PrizeView>;
  you: SelfView;
}

export type ClientMessage =
  | { t: 'create'; name: string }
  | { t: 'join'; code: string; name: string }
  | { t: 'resume'; code: string; token: string }
  | { t: 'leave' }
  | { t: 'stakes'; stakes: Stakes | null }
  | { t: 'cards'; count: number }
  | { t: 'reroll' }
  | { t: 'start' }
  | { t: 'draw' }
  | { t: 'auto'; on: boolean; intervalMs: number }
  | { t: 'mark'; card: number; n: number }
  | { t: 'claim'; prize: Prize }
  | { t: 'react'; emoji: string }
  | { t: 'chat'; text: string }
  | { t: 'kick'; id: string }
  | { t: 'again' }
  | { t: 'cancel' }
  | { t: 'ping' };

export type ErrorCode =
  | 'bad-name'
  | 'no-room'
  | 'room-full'
  | 'server-full'
  | 'slow-down'
  | 'session-expired'
  | 'prize-closed'
  | 'locked';

export type ServerMessage =
  /** `chat` holds the latest messages, oldest first. */
  | { t: 'joined'; code: string; token: string; chat: ChatMessage[] }
  | { t: 'chat'; message: ChatMessage }
  | { t: 'state'; room: RoomView }
  | { t: 'win'; prize: Prize; playerId: string; name: string }
  | { t: 'false-claim'; prize: Prize; playerId: string; name: string }
  | { t: 'react'; playerId: string; name: string; color: number; emoji: string }
  | { t: 'cancelled'; refunded: boolean }
  | { t: 'stakes-changed'; staked: boolean }
  | { t: 'left'; reason: 'left' | 'kicked' }
  | { t: 'error'; code: ErrorCode }
  | { t: 'pong' };

/** WebSocket close code: the same player connected from another tab. */
export const CLOSE_REPLACED = 4001;
