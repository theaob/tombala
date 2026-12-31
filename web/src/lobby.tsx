import { useMemo, useState } from 'preact/hooks';
import { renderSVG } from 'uqr';
import { MAX_CARDS, MIN_BUYERS, type RoomView } from '../../shared/protocol.ts';
import { LedgerTable, money, StakesPanel, Stepper } from './money.tsx';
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
  const [editing, setEditing] = useState(false);
  const count = you.cards.length;
  const enoughBuyers = !room.stakes || room.players.filter((p) => p.cardCount).length >= MIN_BUYERS;

  return (
    <main class={`lobby ${room.stakes && !isHost ? 'buyer' : ''}`}>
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
              {room.stakes && <span class={p.cardCount ? 'bought' : 'none'}>{p.cardCount ? `${p.cardCount} kart` : 'kart almadı'}</span>}
              {isHost && p.id !== you.id && (
                <button type="button" class="icon" aria-label={`${p.name} odadan çıkar`} onClick={() => send({ t: 'kick', id: p.id })}>
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <div class="play">
        <StakesPanel room={room} isHost={isHost} editing={editing} setEditing={setEditing} />

        <section class="pick">
          <div class="pick-head">
            <h2>{room.stakes ? 'Kart al' : 'Kartın'}</h2>
            {room.stakes && (
              <Stepper label="Kart sayısı" value={count} min={0} max={MAX_CARDS} onChange={(n) => send({ t: 'cards', count: n })} />
            )}
            <button type="button" class="secondary" disabled={!count} onClick={() => send({ t: 'reroll' })}>
              Değiştir
            </button>
          </div>
          {room.stakes && (
            <p>
              {count ? (
                <>
                  {count} kart için <b>{money(count * room.stakes.price * 100)}</b> ödeyeceksin.
                </>
              ) : (
                'Kart almazsan bu oyunu izlersin.'
              )}
            </p>
          )}
          {you.cards.map((card, i) => (
            <CardView key={card.grid.join()} card={card} marks={[]} label={`${i + 1}. kartın`} />
          ))}
        </section>

        <LedgerTable room={room} />
      </div>

      <footer class="start">
        {!isHost ? (
          <p>Oda sahibi başlatınca oyun açılacak.</p>
        ) : editing ? (
          <p>Başlatmadan önce fiyatı ve payları kaydet.</p>
        ) : enoughBuyers ? (
          <button type="button" class="primary" onClick={() => send({ t: 'start' })}>
            Oyunu başlat
          </button>
        ) : (
          <p>Başlamak için en az {MIN_BUYERS} kişi kart almalı.</p>
        )}
      </footer>
    </main>
  );
}
