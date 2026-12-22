/**
 * 对局回放日志存储（node:sqlite，Node 24 内置）。
 * 记录每局结算结果、名次与规则引擎产生的事件日志（出牌、贡牌、借风、结算等），用于调试与回放。
 */
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

import type { ReplayRecord, ReplayEvent } from "./runtimeConfig.js";
export type { ReplayRecord, ReplayEvent } from "./runtimeConfig.js";

export interface ReplaySummary {
  roomCode: string;
  handNo: number;
  outcome: string;
  ranks: number[];
  finishedAt: string;
  eventCount: number;
}

export class ReplayStore {
  private db: DatabaseSync | null = null;
  public readonly enabled: boolean;

  constructor(path: string | null) {
    this.enabled = path !== null;
    if (!path) return;
    if (path !== ":memory:") {
      const dir = dirname(path);
      if (dir && dir !== ".") mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS hands (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_code TEXT NOT NULL,
        hand_no INTEGER NOT NULL,
        outcome TEXT NOT NULL,
        ranks TEXT NOT NULL,
        events TEXT NOT NULL,
        finished_at TEXT NOT NULL,
        UNIQUE(room_code, hand_no)
      );
    `);
  }

  saveHand(record: ReplayRecord): void {
    if (!this.db) return;
    try {
      this.db
        .prepare(
          `INSERT INTO hands (room_code, hand_no, outcome, ranks, events, finished_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(room_code, hand_no) DO UPDATE SET
             outcome = excluded.outcome, ranks = excluded.ranks,
             events = excluded.events, finished_at = excluded.finished_at`,
        )
        .run(
          record.roomCode,
          record.handNo,
          record.outcome,
          JSON.stringify(record.ranks),
          JSON.stringify(record.events),
          record.finishedAt,
        );
    } catch (err) {
      // 持久化失败不阻塞对局
      console.error("[replay] saveHand failed:", err);
    }
  }

  listHands(roomCode: string): ReplaySummary[] {
    if (!this.db) return [];
    const rows = this.db
      .prepare(
        `SELECT room_code, hand_no, outcome, ranks, events, finished_at FROM hands
         WHERE room_code = ? ORDER BY hand_no DESC LIMIT 100`,
      )
      .all(roomCode) as Array<Record<string, unknown>>;
    return rows.map((r) => {
      const events = safeParseArray(String(r.events));
      return {
        roomCode: String(r.room_code),
        handNo: Number(r.hand_no),
        outcome: String(r.outcome),
        ranks: safeParseArray(String(r.ranks)).map(Number),
        finishedAt: String(r.finished_at),
        eventCount: events.length,
      };
    });
  }

  getHand(roomCode: string, handNo: number): ReplayRecord | null {
    if (!this.db) return null;
    const row = this.db
      .prepare(
        `SELECT room_code, hand_no, outcome, ranks, events, finished_at FROM hands
         WHERE room_code = ? AND hand_no = ?`,
      )
      .get(roomCode, handNo) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      roomCode: String(row.room_code),
      handNo: Number(row.hand_no),
      outcome: String(row.outcome),
      ranks: safeParseArray(String(row.ranks)).map(Number),
      events: safeParseArray(String(row.events)) as ReplayEvent[],
      finishedAt: String(row.finished_at),
    };
  }

  close(): void {
    try {
      this.db?.close();
    } catch {
      /* ignore */
    }
    this.db = null;
  }
}

function safeParseArray(s: string): unknown[] {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
