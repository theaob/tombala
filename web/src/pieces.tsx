import type { ComponentChildren } from 'preact';
import type { Card } from '../../shared/protocol.ts';

/** The numbered wooden disc that comes out of the bag. */
export function Disc({ n, class: extra = '' }: { n: number; class?: string }) {
  // 6 and 9 are underlined, as on real pieces.
  return (
    <span class={`disc ${extra}`}>
      <span class={n === 6 || n === 9 ? 'underlined' : ''}>{n}</span>
    </span>
  );
}

export function Bag() {
  return (
    <svg class="bag" viewBox="0 0 120 124" aria-hidden="true">
      <ellipse cx="60" cy="115" rx="50" ry="7" fill="#06231f" opacity=".45" />
      <path d="M42 36C20 52 8 74 10 94c2 17 22 23 50 23s48-6 50-23c2-20-10-42-32-58z" fill="#c3203a" />
      <path d="M78 36c22 16 34 38 32 58-2 17-22 23-50 23-6 0-12-.3-17-.9C74 112 92 96 90 72c-1-14-6-26-12-36z" fill="#8d1229" />
      <path d="M46 44C32 58 24 76 25 92M58 44c-4 18-6 36-3 54" stroke="#e4576c" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7" />
      <path d="M40 34C34 24 30 14 34 6c5 5 9 6 13 2 4 6 9 6 13 0 4 6 9 6 13 0 4 4 8 3 13-2 4 8 0 18-6 28z" fill="#d42a45" />
      <path d="M41 30c-3-6-5-12-4-17 6 4 11 3 14-1 3 4 6 5 9 2 3 3 6 2 9-2 3 4 8 5 14 1 1 5-1 11-4 17z" fill="#5f0b1b" />
      <path d="M38 35c12 6 32 6 44 0" stroke="#ffd23f" stroke-width="5" fill="none" stroke-linecap="round" />
      <path d="M78 37c8 6 10 14 6 22M80 36c12 3 17 10 17 18" stroke="#ffd23f" stroke-width="3" fill="none" stroke-linecap="round" />
      <circle cx="84" cy="61" r="4" fill="#ffd23f" />
      <circle cx="97" cy="56" r="4" fill="#ffd23f" />
    </svg>
  );
}

interface CardProps {
  card: Card;
  marks: number[];
  /** Leave out for a card that is only shown. */
  onPick?: (n: number, cell: HTMLElement) => void;
  label: string;
  footer?: ComponentChildren;
}

export function CardView({ card, marks, onPick, label }: CardProps) {
  return (
    <div class={`card c${card.color}`} role="group" aria-label={label}>
      {card.grid.map((row, r) => {
        const done = row.every((n) => n === null || marks.includes(n));
        return (
          <div class={`row ${done ? 'done' : ''}`} key={r}>
            {row.map((n, c) => {
              if (n === null) return <span class="blank" key={c} />;
              const marked = marks.includes(n);
              const content = (
                <>
                  {n}
                  {marked && <Disc n={n} />}
                </>
              );
              return onPick ? (
                <button
                  type="button"
                  class="cell"
                  key={c}
                  aria-label={marked ? `${n}, işaretli` : `${n}`}
                  aria-pressed={marked}
                  onClick={(e) => !marked && onPick(n, e.currentTarget)}
                >
                  {content}
                </button>
              ) : (
                <span class="cell" key={c}>
                  {content}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
