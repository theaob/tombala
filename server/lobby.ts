import { randomInt } from 'node:crypto';
import { type ClientMessage, CODE_ALPHABET, CODE_LENGTH, MAX_NAME_LENGTH, type ServerMessage } from '../shared/protocol.ts';
import { type Player, Room, type Send } from './room.ts';

const ROOM_IDLE_MS = 30 * 60_000;

export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const flat = raw.normalize('NFC').replace(/[\p{C}\s]+/gu, ' ').trim();
  return [...flat].slice(0, MAX_NAME_LENGTH).join('').trim();
}

/** One browser connection: at most one seat, in one room. */
export interface Connection {
  send: Send;
  /** Close it because the same player showed up elsewhere. */
  replaced: () => void;
  seat?: { room: Room; player: Player };
}

/** All rooms on this server. */
export class Lobby {
  readonly rooms = new Map<string, Room>();
  private readonly seats = new Map<Player, Connection>();
  private readonly maxRooms: number;

  constructor(maxRooms = 500) {
    this.maxRooms = maxRooms;
  }

  receive(conn: Connection, msg: ClientMessage) {
    if (msg.t === 'ping') return conn.send({ t: 'pong' });
    if (msg.t === 'create' || msg.t === 'join' || msg.t === 'resume') {
      if (!conn.seat) this.enter(conn, msg);
      return;
    }
    // A kicked player's connection stays open but no longer has a seat.
    if (!conn.seat) return;
    const { room, player } = conn.seat;
    if (!room.players.has(player.id)) {
      this.vacate(conn);
      return;
    }
    room.handle(player, msg);
    this.releaseKicked(room);
    if (!room.players.size) this.drop(room);
  }

  closed(conn: Connection) {
    const seat = conn.seat;
    if (!seat) return;
    this.vacate(conn);
    if (seat.room.players.has(seat.player.id)) seat.room.disconnect(seat.player);
  }

  sweep(now = Date.now()) {
    for (const room of this.rooms.values()) {
      room.sweep(now);
      if (room.hasAudience()) room.lastActive = now;
      if (!room.players.size || now - room.lastActive > ROOM_IDLE_MS) this.drop(room);
    }
  }

  private enter(conn: Connection, msg: Extract<ClientMessage, { t: 'create' | 'join' | 'resume' }>) {
    const fail = (code: Extract<ServerMessage, { t: 'error' }>['code']) => conn.send({ t: 'error', code });

    if (msg.t === 'resume') {
      const room = this.rooms.get(String(msg.code));
      const player = room?.findByToken(String(msg.token));
      if (!room || !player) return fail('session-expired');
      const previous = this.seats.get(player);
      if (previous) {
        this.vacate(previous);
        previous.replaced();
      }
      this.seat(conn, room, player);
      return room.resume(player, conn.send);
    }

    const name = cleanName(msg.name);
    if (!name) return fail('bad-name');
    let room: Room | undefined;
    if (msg.t === 'create') {
      if (this.rooms.size >= this.maxRooms) return fail('server-full');
      room = new Room(this.newCode());
      this.rooms.set(room.code, room);
    } else {
      room = this.rooms.get(String(msg.code).toUpperCase());
      if (!room) return fail('no-room');
    }
    const player = room.join(name, conn.send);
    if (!player) return fail('room-full');
    this.seat(conn, room, player);
  }

  private seat(conn: Connection, room: Room, player: Player) {
    conn.seat = { room, player };
    this.seats.set(player, conn);
  }

  private vacate(conn: Connection) {
    if (conn.seat) this.seats.delete(conn.seat.player);
    conn.seat = undefined;
  }

  private releaseKicked(room: Room) {
    for (const [player, conn] of this.seats) {
      if (conn.seat?.room === room && !room.players.has(player.id)) this.vacate(conn);
    }
  }

  private drop(room: Room) {
    room.dispose();
    this.rooms.delete(room.code);
  }

  private newCode(): string {
    for (;;) {
      const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }
}
