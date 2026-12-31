import { useMemo } from 'preact/hooks';
import { renderSVG } from 'uqr';
import { MAX_CARDS, type RoomView } from '../../shared/protocol.ts';
import { CardView } from './pieces.tsx';
import { inviteUrl, send, toast } from './store.ts';

async function invite(code: string) {
  const url = inviteUrl(code);
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Tombala', text: `Tombala oynuyoruz! Oda kodu: ${code}`, url });
    } catch {
      // Closed the share sheet.
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Davet bağlantısı kopyalandı.');
  } catch {
    // The clipboard is only available over HTTPS.
    prompt('Davet bağlantısını kopyala:', url);
  }
}

export function LobbyScreen({ room }: { room: RoomView }) {
  const { you } = room;
  const isHost = room.hostId === you.id;
  const qr = useMemo(() => renderSVG(inviteUrl(room.code), { border: 2, ecc: 'M' }), [room.code]);
  const count = you.cards.length;

  return (
    <main class="lobby">
      <section class="invite">
        <div class="qr" role="img" aria-label="Odaya katılmak için QR kod" dangerouslySetInnerHTML={{ __html: qr }} />
        <div>
          <h2>Oda kodu</h2>
          <p class="big-code">{room.code}</p>
          <button type="button" class="secondary" onClick={() => invite(room.code)}>
            Davet gönder
          </button>
        </div>
      </section>

      <section class="people">
        <h2>Masadakiler ({room.players.length})</h2>
        <ul>
          {room.players.map((p) => (
            <li key={p.id} class={p.online ? '' : 'offline'}>
              <span class={`dot c${p.color}`}>{[...p.name][0]?.toLocaleUpperCase('tr')}</span>
              <span class="who">
                {p.name}
                {p.id === you.id && ' (sen)'}
              </span>
              <small>
                {!p.online ? 'bağlantısı koptu' : p.id === room.hostId ? 'oda sahibi' : ''}
                {p.tombalas > 0 && ` ${p.tombalas} tombala`}
              </small>
              {isHost && p.id !== you.id && (
                <button type="button" class="icon" aria-label={`${p.name} odadan çıkar`} onClick={() => send({ t: 'kick', id: p.id })}>
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section class="pick">
        <div class="pick-head">
          <h2>Kartların</h2>
          <div class="segments" role="group" aria-label="Kart sayısı">
            {Array.from({ length: MAX_CARDS }, (_, i) => i + 1).map((n) => (
              <button type="button" key={n} aria-pressed={n === count} onClick={() => send({ t: 'cards', count: n })}>
                {n}
              </button>
            ))}
          </div>
          <button type="button" class="secondary" onClick={() => send({ t: 'reroll' })}>
            Değiştir
          </button>
        </div>
        {you.cards.map((card, i) => (
          <CardView key={card.grid.join()} card={card} marks={[]} label={`${i + 1}. kartın`} />
        ))}
      </section>

      <footer class="start">
        {isHost ? (
          <button type="button" class="primary" onClick={() => send({ t: 'start' })}>
            Oyunu başlat
          </button>
        ) : (
          <p>Oda sahibi başlatınca oyun açılacak.</p>
        )}
      </footer>
    </main>
  );
}
