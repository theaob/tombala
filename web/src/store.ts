import { useEffect, useState } from 'preact/hooks';
import {
  type ChatMessage,
  type ClientMessage,
  CLOSE_REPLACED,
  CODE_ALPHABET,
  CODE_LENGTH,
  type ErrorCode,
  type Prize,
  type RoomView,
  type ServerMessage,
} from '../../shared/protocol.ts';
import { confetti, playSound, speakNumber } from './fx.ts';

export const PRIZE_NAMES: Record<Prize, string> = { cinko1: '1. Çinko', cinko2: '2. Çinko', tombala: 'Tombala' };

const ERRORS: Record<ErrorCode, string> = {
  'bad-name': 'Önce bir isim yaz.',
  'no-room': 'Bu kodla açık bir oda yok. Kodu kontrol et.',
  'room-full': 'Bu oda dolu.',
  'server-full': 'Şu anda yeni oda açılamıyor. Biraz sonra tekrar dene.',
  'slow-down': 'Biraz yavaş! Birkaç saniye sonra tekrar dene.',
  'session-expired': 'Bu oyun sona ermiş ya da yerin boşaltılmış. Yeniden katılabilirsin.',
  'prize-closed': 'Geç kaldın, bu ödül verildi.',
  locked: 'Yanlış bildirimden sonra kısa bir süre beklemelisin.',
};

export interface Toast {
  id: number;
  text: string;
}
export interface Reaction {
  id: number;
  emoji: string;
  name: string;
  color: number;
  x: number;
}
export interface Banner {
  id: number;
  title: string;
  names: string[];
  prize: Prize;
}

export interface State {
  status: 'connecting' | 'online' | 'replaced';
  room: RoomView | null;
  /** Local clock when `room` arrived; its durations count from here. */
  at: number;
  /** Trying to get back to a seat we had before. */
  resuming: boolean;
  toasts: Toast[];
  reactions: Reaction[];
  banner: Banner | null;
  sound: boolean;
  chat: ChatMessage[];
  chatOpen: boolean;
  /** Id of the newest message that has been on screen. */
  chatRead: number;
}

let state: State = {
  status: 'connecting',
  room: null,
  at: 0,
  resuming: false,
  toasts: [],
  reactions: [],
  banner: null,
  sound: false,
  chat: [],
  chatOpen: false,
  chatRead: 0,
};
const listeners = new Set<() => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function useStore(): State {
  const [value, update] = useState(state);
  useEffect(() => {
    const listener = () => update(state);
    listeners.add(listener);
    listener();
    return () => void listeners.delete(listener);
  }, []);
  return value;
}

/** Whole seconds left until `durationMs` after the last server update. */
export function useSecondsLeft(durationMs: number | null, at: number): number {
  const left = () => (durationMs === null ? 0 : Math.max(0, Math.ceil((at + durationMs - performance.now()) / 1000)));
  const [, tick] = useState(0);
  useEffect(() => {
    if (!left()) return;
    const timer = setInterval(() => {
      tick((n) => n + 1);
      if (!left()) clearInterval(timer);
    }, 100);
    return () => clearInterval(timer);
  }, [durationMs, at]);
  return left();
}

// ---- What the browser remembers -------------------------------------------

const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(`tombala:${key}`);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(`tombala:${key}`);
      else localStorage.setItem(`tombala:${key}`, value);
    } catch {
      // Private mode: the game works, only reconnecting after a reload does not.
    }
  },
};

export const savedName = () => storage.get('name') ?? '';

export function normalizeCode(raw: string): string {
  return [...raw.toUpperCase()]
    .filter((c) => CODE_ALPHABET.includes(c))
    .slice(0, CODE_LENGTH)
    .join('');
}

export function codeFromUrl(): string {
  const code = normalizeCode(location.hash.slice(1));
  return code.length === CODE_LENGTH ? code : '';
}

export const inviteUrl = (code: string) => `${location.origin}${location.pathname}#${code}`;

// ---- Connection ------------------------------------------------------------

let socket: WebSocket | null = null;
let retry = 0;
let retryTimer: number | undefined;
let nextId = 1;
/** Marks the player has tapped that the server has not confirmed yet. */
let pendingMarks: { card: number; n: number }[] = [];

export function connect() {
  clearTimeout(retryTimer);
  const url = new URL('ws', location.origin + location.pathname);
  url.protocol = url.protocol.replace('http', 'ws');
  const ws = new WebSocket(url);
  socket = ws;

  ws.onopen = () => {
    retry = 0;
    const code = codeFromUrl();
    const token = code && storage.get(code);
    set({ status: 'online', resuming: Boolean(token) });
    if (token) send({ t: 'resume', code, token });
  };
  ws.onmessage = (event) => receive(JSON.parse(event.data));
  ws.onclose = (event) => {
    if (socket !== ws) return;
    socket = null;
    if (event.code === CLOSE_REPLACED) return set({ status: 'replaced' });
    set({ status: 'connecting' });
    retryTimer = window.setTimeout(connect, Math.min(8_000, 400 * 2 ** retry++));
  };
}

export function send(msg: ClientMessage) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}

let probe: number | undefined;
/** Phones often leave a dead socket behind after sleeping: test it on return. */
function checkConnection() {
  if (document.visibilityState !== 'visible' || state.status === 'replaced') return;
  if (socket?.readyState === WebSocket.OPEN) {
    const ws = socket;
    clearTimeout(probe);
    probe = window.setTimeout(() => {
      if (socket !== ws) return;
      socket = null;
      ws.close();
      connect();
    }, 2_500);
    send({ t: 'ping' });
  } else if (!socket) {
    retry = 0;
    connect();
  }
}
document.addEventListener('visibilitychange', checkConnection);
window.addEventListener('online', checkConnection);
window.addEventListener('hashchange', () => {
  const code = codeFromUrl();
  if (code && code !== state.room?.code) location.reload();
});

function receive(msg: ServerMessage) {
  clearTimeout(probe);
  switch (msg.t) {
    case 'joined': {
      const newest = msg.chat.at(-1)?.id ?? 0;
      // After a reload or on joining, the history is no news. After a dropped connection it may be.
      set({ chat: msg.chat, chatRead: state.room && !state.chatOpen ? state.chatRead : newest });
      storage.set(msg.code, msg.token);
      history.replaceState(null, '', `#${msg.code}`);
      for (const mark of pendingMarks) send({ t: 'mark', ...mark });
      return;
    }
    case 'chat': {
      const { message } = msg;
      const seen = state.chatOpen || message.playerId === state.room?.you.id;
      set({ chat: [...state.chat.slice(-199), message], chatRead: seen ? message.id : state.chatRead });
      return;
    }
    case 'state':
      return receiveRoom(msg.room);
    case 'win': {
      const mine = msg.playerId === state.room?.you.id;
      const tie = state.banner?.prize === msg.prize ? state.banner.names : [];
      showBanner(msg.prize, [...tie, msg.name]);
      confetti(msg.prize === 'tombala' ? 260 : mine ? 160 : 70);
      if (state.sound) playSound(msg.prize === 'tombala' ? 'tombala' : 'win');
      if (mine) navigator.vibrate?.([80, 60, 160]);
      return;
    }
    case 'false-claim': {
      const mine = msg.playerId === state.room?.you.id;
      const prize = PRIZE_NAMES[msg.prize];
      toast(mine ? `Olmadı, ${prize} için eksiğin var.` : `${msg.name} yanlış ${prize} dedi!`);
      if (state.sound) playSound('wrong');
      return;
    }
    case 'react': {
      const reaction = { id: nextId++, emoji: msg.emoji, name: msg.name, color: msg.color, x: 6 + Math.random() * 76 };
      set({ reactions: [...state.reactions.slice(-30), reaction] });
      setTimeout(() => set({ reactions: state.reactions.filter((r) => r.id !== reaction.id) }), 3_000);
      return;
    }
    case 'stakes-changed':
      return toast(msg.staked ? 'Oyun paralı: fiyata bak, kartını al.' : 'Artık parasız oynanıyor.');
    case 'cancelled':
      return toast(msg.refunded ? 'Oyun iptal edildi, kart paraları iade edildi.' : 'Oyun iptal edildi.');
    case 'left':
      forgetRoom();
      if (msg.reason === 'kicked') toast('Oda sahibi seni odadan çıkardı.');
      return;
    case 'error':
      if (msg.code === 'session-expired') {
        storage.set(codeFromUrl(), null);
        set({ room: null, resuming: false });
      }
      return toast(ERRORS[msg.code]);
  }
}

function receiveRoom(room: RoomView) {
  const before = state.room;
  if (room.phase !== 'playing') pendingMarks = [];
  pendingMarks = pendingMarks.filter(({ card, n }) => !room.you.marks[card]?.includes(n));
  if (pendingMarks.length) room = withMarks(room);

  const drewOne = before && before.round === room.round && room.drawn.length === before.drawn.length + 1;
  if (drewOne && state.sound) {
    playSound('draw');
    speakNumber(room.drawn.at(-1)!);
  }
  set({ room, at: performance.now(), resuming: false });
}

function withMarks(room: RoomView): RoomView {
  const marks = room.you.marks.map((list, card) => [
    ...list,
    ...pendingMarks.filter((p) => p.card === card && !list.includes(p.n)).map((p) => p.n),
  ]);
  return { ...room, you: { ...room.you, marks } };
}

function forgetRoom() {
  if (state.room) storage.set(state.room.code, null);
  pendingMarks = [];
  history.replaceState(null, '', location.pathname);
  set({ room: null, banner: null, chat: [], chatOpen: false, chatRead: 0 });
}

function showBanner(prize: Prize, names: string[]) {
  const banner = { id: nextId++, title: PRIZE_NAMES[prize], names, prize };
  set({ banner });
  setTimeout(() => state.banner?.id === banner.id && set({ banner: null }), 4_500);
}

// ---- Actions ---------------------------------------------------------------

export function toast(text: string) {
  if (state.toasts.some((t) => t.text === text)) return;
  const item = { id: nextId++, text };
  set({ toasts: [...state.toasts.slice(-2), item] });
  setTimeout(() => set({ toasts: state.toasts.filter((t) => t.id !== item.id) }), 3_200);
}

export function setSound(sound: boolean) {
  set({ sound });
  if (sound) playSound('mark');
}

export function setChatOpen(chatOpen: boolean) {
  set({ chatOpen, chatRead: state.chat.at(-1)?.id ?? 0 });
}

export function createRoom(name: string) {
  storage.set('name', name);
  // One phone calling the numbers is enough, so sound starts on for the host only.
  set({ sound: true });
  send({ t: 'create', name });
}

export function joinRoom(code: string, name: string) {
  storage.set('name', name);
  send({ t: 'join', code, name });
}

export function mark(card: number, n: number) {
  const { room } = state;
  if (!room || room.phase !== 'playing') return;
  pendingMarks.push({ card, n });
  send({ t: 'mark', card, n });
  if (state.sound) playSound('mark');
  set({ room: withMarks(room) });
}
