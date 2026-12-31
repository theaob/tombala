import { useState } from 'preact/hooks';
import { CODE_LENGTH, MAX_NAME_LENGTH } from '../../shared/protocol.ts';
import { Bag, CardView, Disc } from './pieces.tsx';
import { codeFromUrl, createRoom, joinRoom, normalizeCode, savedName, toast } from './store.ts';

const SAMPLE = {
  color: 1,
  grid: [
    [4, null, 23, null, 41, null, 60, 77, null],
    [null, 12, null, 35, 48, null, null, 79, 81],
    [9, 18, null, 36, null, 52, null, null, 90],
  ],
};

export function Home({ online }: { online: boolean }) {
  const [name, setName] = useState(savedName);
  const [invited, setInvited] = useState(codeFromUrl);
  const [code, setCode] = useState('');

  const withName = (action: () => void) => {
    if (name.trim()) return action();
    toast('Önce bir isim yaz.');
    document.getElementById('name')?.focus();
  };
  const join = (event: Event) => {
    event.preventDefault();
    const target = invited || code;
    withName(() => (target.length === CODE_LENGTH ? joinRoom(target, name) : toast('Oda kodu 4 harf olmalı.')));
  };

  return (
    <main class="home">
      <div class="scene" aria-hidden="true">
        <CardView card={SAMPLE} marks={[12, 41, 77]} label="" />
        <Bag />
        <Disc n={90} class="d1" />
        <Disc n={22} class="d2" />
        <Disc n={7} class="d3" />
        <Disc n={45} class="d4" />
      </div>
      <form class="entry" onSubmit={join}>
        <h1>Tombala</h1>
        <p>{invited ? 'Masaya davetlisin. Adını yaz, kartın hazır.' : 'Herkes kendi telefonundan, aynı anda aynı oyunda.'}</p>
        <label for="name">Adın</label>
        <input
          id="name"
          value={name}
          maxLength={MAX_NAME_LENGTH}
          autocomplete="nickname"
          placeholder="Örneğin Ayşe"
          onInput={(e) => setName(e.currentTarget.value)}
        />
        {invited ? (
          <>
            <button class="primary" disabled={!online}>
              {invited} odasına katıl
            </button>
            <button type="button" class="quiet" onClick={() => setInvited('')}>
              Başka bir oda
            </button>
          </>
        ) : (
          <>
            <button type="button" class="primary" disabled={!online} onClick={() => withName(() => createRoom(name))}>
              Oda kur
            </button>
            <label for="code">Oda kodun varsa</label>
            <div class="join">
              <input
                id="code"
                class="code"
                value={code}
                autocomplete="off"
                autocapitalize="characters"
                spellcheck={false}
                placeholder="KRTZ"
                onInput={(e) => {
                  const next = normalizeCode(e.currentTarget.value);
                  e.currentTarget.value = next;
                  setCode(next);
                }}
              />
              <button class="secondary" disabled={!online}>
                Katıl
              </button>
            </div>
          </>
        )}
      </form>
    </main>
  );
}
