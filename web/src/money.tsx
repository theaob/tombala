import { type StateUpdater, useState } from 'preact/hooks';
import { MAX_CARD_PRICE, type RoomView, type Stakes } from '../../shared/protocol.ts';
import { send, toast } from './store.ts';

const lira = new Intl.NumberFormat('tr-TR', {
  style: 'currency',
  currency: 'TRY',
  trailingZeroDisplay: 'stripIfInteger',
} as Intl.NumberFormatOptions);

/** Kuruş to "₺12,50". */
export const money = (kurus: number) => lira.format(kurus / 100);
const signed = (kurus: number) => (kurus > 0 ? '+' : kurus < 0 ? '−' : '') + money(Math.abs(kurus));

const tombalaPercent = (s: Pick<Stakes, 'cinko1' | 'cinko2'>) => 100 - s.cinko1 - s.cinko2;
const DEFAULTS: Stakes = { price: 10, cinko1: 20, cinko2: 30 };

/** For fun or for money: the host decides, everyone sees the terms. */
interface StakesPanelProps {
  room: RoomView;
  isHost: boolean;
  /** The host has the form open: nothing in it counts until it is saved. */
  editing: boolean;
  setEditing: (value: StateUpdater<boolean>) => void;
}

export function StakesPanel({ room, isHost, editing, setEditing }: StakesPanelProps) {
  const { stakes } = room;
  const staked = stakes !== null || editing;

  return (
    <section class="stakes">
      <div class="stakes-head">
        <h2>{staked ? 'Paralı oyun' : 'Eğlencesine'}</h2>
        {isHost && (
          <div class="segments" role="group" aria-label="Oyun türü">
            <button
              type="button"
              aria-pressed={!staked}
              onClick={() => {
                setEditing(false);
                if (stakes) send({ t: 'stakes', stakes: null });
              }}
            >
              Parasız
            </button>
            <button type="button" aria-pressed={staked} onClick={() => !stakes && setEditing(true)}>
              Paralı
            </button>
          </div>
        )}
      </div>
      {isHost && editing ? (
        <StakesForm initial={stakes ?? DEFAULTS} onDone={() => setEditing(false)} />
      ) : stakes ? (
        <>
          <dl class="terms">
            <div>
              <dt>Kart</dt>
              <dd>{money(stakes.price * 100)}</dd>
            </div>
            <div>
              <dt>1. Çinko</dt>
              <dd>%{stakes.cinko1}</dd>
            </div>
            <div>
              <dt>2. Çinko</dt>
              <dd>%{stakes.cinko2}</dd>
            </div>
            <div>
              <dt>Tombala</dt>
              <dd>%{tombalaPercent(stakes)}</dd>
            </div>
          </dl>
          <p class="pot">
            Kasa <b>{money(room.pot)}</b>
          </p>
          {isHost && (
            <button type="button" class="quiet" onClick={() => setEditing(true)}>
              Fiyatı veya payları değiştir
            </button>
          )}
        </>
      ) : (
        <p>Herkes bir kartla oynar, para yok.</p>
      )}
    </section>
  );
}

function StakesForm({ initial, onDone }: { initial: Stakes; onDone: () => void }) {
  const [price, setPrice] = useState(String(initial.price));
  const [cinko1, setCinko1] = useState(initial.cinko1);
  const [cinko2, setCinko2] = useState(initial.cinko2);
  const rest = tombalaPercent({ cinko1, cinko2 });

  const save = (event: Event) => {
    event.preventDefault();
    const amount = Number(price);
    if (!Number.isInteger(amount) || amount < 1 || amount > MAX_CARD_PRICE) {
      return toast(`Kart fiyatı 1 ile ${MAX_CARD_PRICE.toLocaleString('tr')} lira arasında olmalı.`);
    }
    send({ t: 'stakes', stakes: { price: amount, cinko1, cinko2 } });
    onDone();
  };

  return (
    <form class="stakes-form" onSubmit={save}>
      <label for="price">Kart fiyatı (₺)</label>
      <input
        id="price"
        inputMode="numeric"
        autocomplete="off"
        value={price}
        onInput={(e) => {
          e.currentTarget.value = e.currentTarget.value.replace(/\D/g, '').slice(0, 5);
          setPrice(e.currentTarget.value);
        }}
      />
      <span>1. Çinko payı</span>
      <Stepper label="1. Çinko payı" value={cinko1} step={5} min={0} max={95 - cinko2} show={(n) => `%${n}`} onChange={setCinko1} />
      <span>2. Çinko payı</span>
      <Stepper label="2. Çinko payı" value={cinko2} step={5} min={0} max={95 - cinko1} show={(n) => `%${n}`} onChange={setCinko2} />
      <span>Tombala payı</span>
      <b>%{rest}</b>
      <button class="secondary">Kaydet</button>
    </form>
  );
}

interface StepperProps {
  label: string;
  value: number;
  step?: number;
  min: number;
  max: number;
  show?: (n: number) => string;
  onChange: (n: number) => void;
}

export function Stepper({ label, value, step = 1, min, max, show = String, onChange }: StepperProps) {
  return (
    <div class="stepper" role="group" aria-label={label}>
      <button type="button" aria-label="Azalt" disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>
        −
      </button>
      <span aria-live="polite">{show(value)}</span>
      <button type="button" aria-label="Artır" disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>
        +
      </button>
    </div>
  );
}

/** Everyone's running total in this room. */
export function LedgerTable({ room }: { room: RoomView }) {
  if (!room.ledger.length) return null;
  return (
    <section class="ledger">
      <h2>Hesap</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Oyuncu</th>
            <th scope="col">Ödedi</th>
            <th scope="col">Kazandı</th>
            <th scope="col">Durum</th>
          </tr>
        </thead>
        <tbody>
          {room.ledger.map((row) => {
            const net = row.won - row.paid;
            return (
              <tr key={row.id}>
                <th scope="row">{row.id === room.you.id ? 'Sen' : row.name}</th>
                <td>{money(row.paid)}</td>
                <td>{money(row.won)}</td>
                <td class={net > 0 ? 'up' : ''}>{signed(net)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <small>Bu odadaki bütün oyunların toplamı. Uygulama para aktarmaz, ödemeyi aranızda yaparsınız.</small>
    </section>
  );
}
