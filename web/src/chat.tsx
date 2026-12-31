import { useEffect, useRef, useState } from 'preact/hooks';
import { type ChatMessage, MAX_CHAT_LENGTH, type RoomView } from '../../shared/protocol.ts';
import { send, setChatOpen } from './store.ts';

const roomy = matchMedia('(min-width: 1000px)');

export function ChatWindow({ room, messages }: { room: RoomView; messages: ChatMessage[] }) {
  const [text, setText] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const atEnd = useRef(true);
  const last = messages.at(-1);
  const me = room.you.id;
  const keyboard = useKeyboardHeight();

  // On a phone, focusing would throw up the keyboard before anything can be read.
  useEffect(() => {
    if (roomy.matches) input.current?.focus();
  }, []);

  // Follow the conversation, unless someone scrolled up to read back.
  useEffect(() => {
    const el = list.current;
    if (el && (atEnd.current || last?.playerId === me)) el.scrollTop = el.scrollHeight;
  }, [last?.id, keyboard > 0]);

  // The text is only cleared once it has really arrived, so nothing typed gets lost.
  const sent = useRef('');
  useEffect(() => {
    if (last?.playerId === me && sent.current) {
      const done = sent.current;
      sent.current = '';
      setText((current) => (current === done ? '' : current));
    }
  }, [last?.id]);

  const submit = (event: Event) => {
    event.preventDefault();
    if (!text.trim()) return;
    sent.current = text;
    send({ t: 'chat', text });
  };

  return (
    <section
      class={`chat in-${room.phase}`}
      aria-label="Sohbet"
      style={{ '--keyboard': `${keyboard}px` }}
      onKeyDown={(e) => e.key === 'Escape' && setChatOpen(false)}
    >
      <header>
        <h2>Sohbet</h2>
        <button type="button" class="icon" aria-label="Sohbeti kapat" onClick={() => setChatOpen(false)}>
          ×
        </button>
      </header>
      <ol
        ref={list}
        aria-live="polite"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {!messages.length && <li class="empty">Henüz mesaj yok. İlk sözü sen söyle.</li>}
        {messages.map((m, i) => (
          <li key={m.id} class={m.playerId === me ? 'own' : ''}>
            {m.playerId !== me && messages[i - 1]?.playerId !== m.playerId && (
              <b>
                <i class={`c${m.color}`} />
                {m.name}
              </b>
            )}
            <span>{m.text}</span>
          </li>
        ))}
      </ol>
      <form onSubmit={submit}>
        <input
          ref={input}
          id="chat-text"
          aria-label="Mesajın"
          placeholder="Mesaj yaz"
          autocomplete="off"
          enterkeyhint="send"
          maxLength={MAX_CHAT_LENGTH}
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
        />
        <button class="primary" disabled={!text.trim()}>
          Gönder
        </button>
      </form>
    </section>
  );
}

/** How much of the page the on-screen keyboard covers; iOS does not resize the page for it. */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const update = () => {
      const covered = window.innerHeight - view.height - view.offsetTop;
      // Small differences are browser bars, and pinch zoom is no keyboard.
      setHeight(view.scale === 1 && covered > 100 ? Math.round(covered) : 0);
    };
    update();
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update);
      view.removeEventListener('scroll', update);
    };
  }, []);
  return height;
}
