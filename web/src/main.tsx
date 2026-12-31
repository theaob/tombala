import '@fontsource/paytone-one/latin.css';
import '@fontsource/paytone-one/latin-ext.css';
import '@fontsource-variable/onest/wght.css';
import './style.css';
import { render } from 'preact';
import { ChatWindow } from './chat.tsx';
import { FinishScreen } from './finish.tsx';
import { GameScreen } from './game.tsx';
import { Home } from './home.tsx';
import { LobbyScreen } from './lobby.tsx';
import { connect, send, setChatOpen, setSound, useStore } from './store.ts';

function App() {
  const { status, room, at, resuming, toasts, reactions, banner, sound, chat, chatOpen, chatRead } = useStore();
  const unread = chat.filter((m) => m.id > chatRead && m.playerId !== room?.you.id).length;

  if (status === 'replaced') {
    return (
      <main class="message">
        <h1>Oyun başka bir sekmede açık</h1>
        <button type="button" class="primary" onClick={() => location.reload()}>
          Burada devam et
        </button>
      </main>
    );
  }

  const leave = () => {
    if (confirm('Odadan çıkarsan kartların silinir. Çıkılsın mı?')) send({ t: 'leave' });
  };

  return (
    <>
      {room && (
        <header class="top">
          <strong>Tombala</strong>
          <span class="room-code">Oda {room.code}</span>
          <button type="button" class="chat-toggle" aria-expanded={chatOpen} onClick={() => setChatOpen(!chatOpen)}>
            Sohbet
            {unread > 0 && (
              <em>
                {unread > 9 ? '9+' : unread}
                <span class="sr"> yeni mesaj</span>
              </em>
            )}
          </button>
          <button type="button" aria-pressed={sound} onClick={() => setSound(!sound)}>
            {sound ? 'Ses açık' : 'Ses kapalı'}
          </button>
          <button type="button" onClick={leave}>
            Çık
          </button>
        </header>
      )}
      {room ? (
        room.phase === 'lobby' ? (
          <LobbyScreen room={room} />
        ) : room.phase === 'playing' ? (
          <GameScreen room={room} at={at} />
        ) : (
          <FinishScreen room={room} />
        )
      ) : resuming ? (
        <main class="message">
          <p>Masana dönülüyor…</p>
        </main>
      ) : (
        <Home online={status === 'online'} />
      )}

      {room && chatOpen && <ChatWindow room={room} messages={chat} />}

      {status === 'connecting' && at > 0 && (
        <p class="reconnecting" role="status">
          Bağlantı koptu, yeniden bağlanılıyor…
        </p>
      )}
      {banner && (
        <div class={`banner ${banner.prize}`} key={banner.id} role="status">
          <b>{banner.title}!</b>
          <span>{banner.names.join(', ')}</span>
        </div>
      )}
      <div class="reactions" aria-hidden="true">
        {reactions.map((r) => (
          <span key={r.id} style={{ left: `${r.x}%` }}>
            {r.emoji}
            <small class={`c${r.color}`}>{r.name}</small>
          </span>
        ))}
      </div>
      <div class="toasts" role="status">
        {toasts.map((t) => (
          <p key={t.id}>{t.text}</p>
        ))}
      </div>
    </>
  );
}

connect();
render(<App />, document.getElementById('app')!);
