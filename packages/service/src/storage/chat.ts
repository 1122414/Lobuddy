import { ChatMessageSchema, ChatSessionSchema, SessionUpdateSchema, localTimestamp, type ChatMessage, type ChatSession, type SessionUpdate } from '@lobuddy/contracts';
import { Store } from './database.js';
import { RpcFault } from '../fault.js';
import type { DatabaseSync } from 'node:sqlite';

export function followsReply(db: DatabaseSync, turnId: string, previous: string): boolean {
  return Boolean(db.prepare(`SELECT 1 FROM chat_message a JOIN chat_message q ON q.session_id=a.session_id
    WHERE a.id=? AND a.role='assistant' AND q.id=? AND q.role='user' AND a.rowid<q.rowid
      AND (julianday(q.created_at)-julianday(a.created_at))*86400 BETWEEN 0 AND 1800
      AND NOT EXISTS (SELECT 1 FROM chat_message m WHERE m.session_id=q.session_id AND m.rowid>a.rowid AND m.rowid<q.rowid)`)
    .get(previous+'-reply',turnId));
}
const ORGANIZER_KEY = 'session_organizer';
type SessionMeta = { group?: string; archived?: boolean; pinned?: boolean };
const bounded = (value: number, max: number) => {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new Error('查询数量不符合限制'); return value;
};
export class ChatRepository {
  constructor(private readonly store: Store, private readonly invalidRecord: () => void = () => {}) {}
  private readOrganizer(): Record<string, SessionMeta> {
    try {
      const row = this.store.connection.prepare('SELECT value FROM app_settings WHERE key=?').get(ORGANIZER_KEY) as { value?: string } | undefined;
      if (!row?.value) return {};
      const parsed = JSON.parse(row.value) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, SessionMeta>) : {};
    } catch {
      return {};
    }
  }
  private writeOrganizer(map: Record<string, SessionMeta>): void {
    this.store.run(
      'INSERT INTO app_settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at',
      ORGANIZER_KEY,
      JSON.stringify(map),
      localTimestamp(),
    );
  }
  getSession(id: string): ChatSession | undefined {
    const row = this.store.connection.prepare('SELECT * FROM chat_session WHERE id=?').get(id);
    if (!row) return undefined;
    const meta = this.readOrganizer()[id];
    return ChatSessionSchema.parse({ ...row, ...(meta ?? {}), messages: this.messages(id) });
  }
  sessions(limit = 20): ChatSession[] {
    const organizer = this.readOrganizer();
    const list = this.store.connection.prepare('SELECT * FROM chat_session ORDER BY updated_at DESC LIMIT ?').all(bounded(limit, 1000))
      .map(row => {
        const record = row as Record<string, unknown>;
        const meta = organizer[String(record.id ?? '')];
        return ChatSessionSchema.parse({ ...record, ...(meta ?? {}), messages: [] });
      });
    return list.sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }
  saveSession(value: ChatSession): void {
    const session = ChatSessionSchema.parse(value);
    this.store.run(`INSERT INTO chat_session(id,pet_id,title,created_at,updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,updated_at=excluded.updated_at`,
      session.id, session.pet_id, session.title, session.created_at, session.updated_at);
  }
  updateSession(input: SessionUpdate): ChatSession {
    const params = SessionUpdateSchema.parse(input);
    return this.store.transaction(() => {
      const existing = this.store.connection.prepare('SELECT * FROM chat_session WHERE id=?').get(params.session_id);
      if (!existing) throw new RpcFault('invalid_request');
      if (params.title !== undefined) {
        this.store.run('UPDATE chat_session SET title=?, updated_at=? WHERE id=?', params.title.trim(), localTimestamp(), params.session_id);
      }
      const organizer = this.readOrganizer();
      const prev = organizer[params.session_id] ?? {};
      const next: SessionMeta = {
        group: params.group !== undefined ? params.group.trim() : (prev.group ?? ''),
        archived: params.archived !== undefined ? params.archived : Boolean(prev.archived),
        pinned: params.pinned !== undefined ? params.pinned : Boolean(prev.pinned),
      };
      if (!next.group && !next.archived && !next.pinned) {
        delete organizer[params.session_id];
      } else {
        organizer[params.session_id] = next;
      }
      this.writeOrganizer(organizer);
      const updated = this.store.connection.prepare('SELECT * FROM chat_session WHERE id=?').get(params.session_id)!;
      return ChatSessionSchema.parse({ ...updated, ...next, messages: [] });
    });
  }
  deleteSession(id: string): boolean {
    return this.store.transaction(() => {
      const existing = this.store.connection.prepare('SELECT id FROM chat_session WHERE id=?').get(id);
      if (!existing) return false;
      this.store.run('DELETE FROM engine_session WHERE session_id=?', id);
      this.store.run('DELETE FROM project_session WHERE session_id=?', id);
      this.store.run('DELETE FROM conversation_summary WHERE session_id=?', id);
      this.store.run('DELETE FROM message_reasoning WHERE message_id IN (SELECT id FROM chat_message WHERE session_id=?)', id);
      this.store.run('DELETE FROM chat_message WHERE session_id=?', id);
      this.store.run('DELETE FROM chat_session WHERE id=?', id);
      const organizer = this.readOrganizer();
      if (id in organizer) {
        delete organizer[id];
        this.writeOrganizer(organizer);
      }
      return true;
    });
  }
  private decode(rows: unknown[]): ChatMessage[] {
    const messages: ChatMessage[] = [];
    for (const row of rows) {
      const value = ChatMessageSchema.safeParse(row);
      if (value.success) messages.push(value.data); else this.invalidRecord();
    }
    return messages;
  }
  messages(sessionId: string, limit = 1000): ChatMessage[] {
    return this.decode(this.store.connection.prepare(
      `SELECT m.*, mr.reasoning AS reasoning
       FROM chat_message m
       LEFT JOIN message_reasoning mr ON mr.message_id = m.id
       WHERE m.session_id=? ORDER BY m.created_at ASC LIMIT ?`,
    ).all(sessionId, bounded(limit, 1000)));
  }
  saveMessage(value: ChatMessage): void {
    const message = ChatMessageSchema.parse(value);
    this.store.transaction(() => {
      this.store.run(`INSERT INTO chat_message(id,session_id,role,content,image_path,created_at) VALUES(?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET session_id=excluded.session_id,role=excluded.role,content=excluded.content,image_path=excluded.image_path,created_at=excluded.created_at`,
        message.id, message.session_id, message.role, message.content, message.image_path, message.created_at);
      if (message.reasoning && message.reasoning.trim()) {
        this.store.run('INSERT OR REPLACE INTO message_reasoning(message_id,reasoning) VALUES(?,?)', message.id, message.reasoning);
      } else {
        this.store.run('DELETE FROM message_reasoning WHERE message_id=?', message.id);
      }
      this.store.run('UPDATE chat_session SET updated_at=? WHERE id=?', localTimestamp(), message.session_id);
    });
  }
  search(query: string, sessionId?: string, limit = 10): ChatMessage[] {
    bounded(limit, 1000);
    const statement = sessionId ? this.store.connection.prepare('SELECT * FROM chat_message WHERE session_id=? AND content LIKE ? ORDER BY created_at DESC LIMIT ?') :
      this.store.connection.prepare('SELECT * FROM chat_message WHERE content LIKE ? ORDER BY created_at DESC LIMIT ?');
    return this.decode(sessionId ? statement.all(sessionId, `%${query}%`, limit) : statement.all(`%${query}%`, limit));
  }
  clear(id: string): void { this.store.run('DELETE FROM chat_message WHERE session_id=?', id); }
}
