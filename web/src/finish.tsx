import type { Prize, RoomView } from '../../shared/protocol.ts';
import { EmojiBar } from './game.tsx';
import { LedgerTable, money } from './money.tsx';
import { CardView } from './pieces.tsx';
import { PRIZE_NAMES, send } from './store.ts';

const list = new Intl.ListFormat('tr', { type: 'conjunction' });

export function FinishScreen({ room }: { room: RoomView }) {
  const { winners } = room.prizes.tombala;
  const names = (prize: Prize) => {
    const { winners, shares } = room.prizes[prize];
    if (!winners.length) return room.stakes ? 'Kimse almadı, payı Tombala’ya eklendi' : 'Kimse almadı';
    return list.format(winners.map((w, i) => (room.stakes ? `${w.name} ${money(shares[i]!)}` : w.name)));
  };
  return (
    <main class="finish">
      <h1>Tombala!</h1>
      <p class="winner">{names('tombala')}</p>
      <p>
        {room.drawn.length} sayıda tamamladı{room.stakes && `, kasa ${money(room.pot)}`}.
      </p>
      {winners.map((w) => (
        <CardView key={w.playerId} card={w.card} marks={w.marks} label={`${w.name}, kazanan kart`} />
      ))}
      <dl>
        {(['cinko1', 'cinko2'] as const).map((prize) => (
          <div key={prize}>
            <dt>{PRIZE_NAMES[prize]}</dt>
            <dd>{names(prize)}</dd>
          </div>
        ))}
      </dl>
      <LedgerTable room={room} />
      {room.hostId === room.you.id ? (
        <button type="button" class="primary" onClick={() => send({ t: 'again' })}>
          Yeni oyun
        </button>
      ) : (
        <p>Yeni oyunu oda sahibi açacak.</p>
      )}
      <EmojiBar />
    </main>
  );
}
