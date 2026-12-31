import { useEffect, useState } from 'preact/hooks';
import { EMOJIS, MAX_INTERVAL_MS, MAX_NUMBER, MIN_INTERVAL_MS, PRIZES, type RoomView } from '../../shared/protocol.ts';
import { money } from './money.tsx';
import { Bag, CardView, Disc } from './pieces.tsx';
import { mark, PRIZE_NAMES, send, toast, useSecondsLeft } from './store.ts';

const wide = matchMedia('(min-width: 1000px)');

export function GameScreen({ room, at }: { room: RoomView; at: number }) {
  useWakeLock();
  const { you, drawn } = room;
  const last = drawn.at(-1);

  const pick = (card: number, n: number, cell: HTMLElement) => {
    if (drawn.includes(n)) return mark(card, n);
    toast(`${n} henüz çekilmedi.`);
    cell.animate(
      [0, -4, 4, -3, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      { duration: 260 },
    );
  };

  return (
    <main class="game">
      <section class="stage">
        <div class="drawing">
          <span class="bag-box" key={`bag${drawn.length}`} data-shake={drawn.length > 0 || undefined}>
            <Bag />
          </span>
          {last ? <Disc key={drawn.length} n={last} class="current" /> : <p class="waiting">İlk sayı bekleniyor</p>}
          <div class="recent" key={`r${drawn.length}`} aria-hidden="true">
            {drawn
              .slice(-6, -1)
              .reverse()
              .map((n) => (
                <Disc key={n} n={n} />
              ))}
          </div>
          <span class="count">
            {room.stakes && <b>Kasa {money(room.pot)}</b>} {drawn.length}/{MAX_NUMBER}
          </span>
        </div>
        <p class="sr" aria-live="polite">
          {last ? `Çekilen sayı: ${last}` : ''}
        </p>
        <div class="timer">
          {room.nextDrawMs !== null && (
            <span key={`${drawn.length}-${room.intervalMs}`} style={{ animationDuration: `${room.nextDrawMs}ms` }} />
          )}
        </div>
        {room.hostId === you.id && <HostControls room={room} at={at} />}
      </section>

      <section class="cards">
        {you.spectator && <p class="note">Bu oyunu izliyorsun. {room.stakes ? 'Yeni oyunda kart alabilirsin.' : 'Yeni oyunda sana da kart verilecek.'}</p>}
        {you.cards.map((card, i) => (
          <CardView
            key={i}
            card={card}
            marks={you.marks[i] ?? []}
            label={`${i + 1}. kartın`}
            onPick={(n, cell) => pick(i, n, cell)}
          />
        ))}
      </section>

      <aside>
        <Players room={room} />
        <details class="board" open={wide.matches}>
          <summary>Çekilen sayılar</summary>
          <ol>
            {Array.from({ length: MAX_NUMBER }, (_, i) => i + 1).map((n) => (
              <li key={n} class={n === last ? 'last' : drawn.includes(n) ? 'out' : ''}>
                {n}
              </li>
            ))}
          </ol>
        </details>
        {room.hostId === you.id && !room.prizes.tombala.winners.length && (
          <button type="button" class="quiet" onClick={() => cancel(room)}>
            Oyunu iptal et
          </button>
        )}
      </aside>

      <footer class="dock">
        {!you.spectator && <Claims room={room} at={at} />}
        <EmojiBar />
      </footer>
    </main>
  );
}

function cancel(room: RoomView) {
  const text = room.stakes
    ? 'Oyun iptal edilsin mi? Kart paraları iade edilir, çinkolar sayılmaz.'
    : 'Oyun iptal edilsin mi? Herkes masaya döner.';
  if (confirm(text)) send({ t: 'cancel' });
}

function HostControls({ room, at }: { room: RoomView; at: number }) {
  const hold = useSecondsLeft(room.holdMs, at);
  const empty = room.drawn.length === MAX_NUMBER;
  const over = room.prizes.tombala.winners.length > 0;
  const setAuto = (on: boolean, intervalMs = room.intervalMs) => send({ t: 'auto', on, intervalMs });
  const step = (ms: number) => setAuto(room.auto, room.intervalMs + ms);
  // The short hold after each draw needs no number; the long one after a win does.
  const celebrating = hold > 2;

  return (
    <div class="host">
      {room.auto ? (
        <button type="button" class="primary" onClick={() => setAuto(false)}>
          Duraklat
        </button>
      ) : (
        <>
          <button type="button" class="primary" disabled={hold > 0 || empty || over} onClick={() => send({ t: 'draw' })}>
            {empty ? 'Torba boş' : celebrating ? `Bekle, ${hold}` : 'Sayı çek'}
          </button>
          <button type="button" class="secondary" disabled={empty || over} onClick={() => setAuto(true)}>
            Otomatik
          </button>
        </>
      )}
      <div class="pace" role="group" aria-label="Otomatik çekiliş aralığı">
        <button type="button" aria-label="Hızlandır" disabled={room.intervalMs <= MIN_INTERVAL_MS} onClick={() => step(-1000)}>
          −
        </button>
        <span>{Math.round(room.intervalMs / 1000)} sn</span>
        <button type="button" aria-label="Yavaşlat" disabled={room.intervalMs >= MAX_INTERVAL_MS} onClick={() => step(1000)}>
          +
        </button>
      </div>
    </div>
  );
}

function Claims({ room, at }: { room: RoomView; at: number }) {
  const locked = useSecondsLeft(room.you.lockedMs, at);
  return (
    <div class="claims">
      {PRIZES.map((prize) => {
        const { winners, open, amount } = room.prizes[prize];
        const mine = winners.some((w) => w.playerId === room.you.id);
        const names = winners.map((w) => w.name).join(', ');
        const note = names || (locked > 0 ? `${locked} sn bekle` : room.stakes ? money(amount) : '');
        return (
          <button
            type="button"
            key={prize}
            class={`claim ${prize} ${mine ? 'mine' : ''}`}
            disabled={!open || mine || locked > 0}
            onClick={() => send({ t: 'claim', prize })}
          >
            <b>{PRIZE_NAMES[prize]}</b>
            {note && <small>{note}</small>}
          </button>
        );
      })}
    </div>
  );
}

export function EmojiBar() {
  return (
    <div class="emojis" role="group" aria-label="Tepki gönder">
      {EMOJIS.map((emoji) => (
        <button type="button" key={emoji} aria-label={`${emoji} gönder`} onClick={() => send({ t: 'react', emoji })}>
          {emoji}
        </button>
      ))}
    </div>
  );
}

function Players({ room }: { room: RoomView }) {
  const players = [...room.players].sort((a, b) => Number(a.spectator) - Number(b.spectator) || a.left - b.left);
  return (
    <ul class="players" aria-label="Oyuncular">
      {players.map((p) => (
        <li key={p.id} class={`${p.online ? '' : 'offline'} ${!p.spectator && p.left <= 2 ? 'close' : ''}`}>
          <span class={`dot c${p.color}`}>{[...p.name][0]?.toLocaleUpperCase('tr')}</span>
          <span class="who">{p.id === room.you.id ? 'Sen' : p.name}</span>
          <small>{p.spectator ? 'izliyor' : `${p.left} kaldı`}</small>
        </li>
      ))}
    </ul>
  );
}

/** Keeps the phone from going dark mid-game (needs HTTPS). */
function useWakeLock() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  useEffect(() => {
    if (!visible || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined;
    let gone = false;
    navigator.wakeLock.request('screen').then(
      (l) => (gone ? void l.release() : (lock = l)),
      () => {},
    );
    return () => {
      gone = true;
      void lock?.release();
    };
  }, [visible]);
}
