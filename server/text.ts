import { MAX_CHAT_LENGTH, MAX_NAME_LENGTH } from '../shared/protocol.ts';

const cut = (text: string, length: number) => [...text].slice(0, length).join('').trim();

export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return cut(raw.normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim(), MAX_NAME_LENGTH);
}

/**
 * One line of text, without control characters or the marks that can turn text around.
 * Joiners stay: emojis such as 👨‍👩‍👧 are made with them.
 */
export function cleanChat(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const text = cut(raw.replace(/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069\s]+/gu, ' ').trim(), MAX_CHAT_LENGTH);
  // Only invisible characters is an empty message.
  return /[^\p{C}\p{M}\s]/u.test(text) ? text : '';
}

/** Allows bursts of `size`, and `perSecond` in the long run. */
export class TokenBucket {
  private readonly size: number;
  private readonly perSecond: number;
  private tokens: number;
  private at = Date.now();

  constructor(size: number, perSecond: number) {
    this.size = size;
    this.perSecond = perSecond;
    this.tokens = size;
  }

  take(cost = 1): boolean {
    const now = Date.now();
    this.tokens = Math.min(this.size, this.tokens + ((now - this.at) / 1000) * this.perSecond);
    this.at = now;
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}
