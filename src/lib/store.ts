import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createClient, type Client } from "@libsql/client";
import type { AgentResponse } from "@fal-ai/client";
import type { Answer, ChatSummary, Prompt } from "./types";

// Why a database at all, when fal already stores conversations? Our one FAL_KEY can read every
// conversation on the account. These tables record which visitor owns which chat, so people only
// ever see their own. They also keep each prompt and the last snapshot, so history opens instantly.

export type SavedAnswer = { answer: Answer; label: string };
export type TurnRow = {
  id: string;
  chatId: string;
  prompt: Prompt;
  response: AgentResponse;
  answers: Record<string, SavedAnswer>;
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS chats (
     id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS chats_by_owner ON chats (owner, updated_at)`,
  `CREATE TABLE IF NOT EXISTS turns (
     id TEXT PRIMARY KEY, chat_id TEXT NOT NULL REFERENCES chats (id), owner TEXT NOT NULL,
     prompt TEXT NOT NULL, response TEXT NOT NULL, answers TEXT NOT NULL DEFAULT '{}',
     created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS turns_by_chat ON turns (chat_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS turns_by_time ON turns (created_at)`,
];

let opening: Promise<Client> | undefined;

function db(): Promise<Client> {
  opening ??= open().catch((error) => {
    opening = undefined; // let the next request try again
    throw error;
  });
  return opening;
}

async function open(): Promise<Client> {
  const url = process.env.DATABASE_URL || "file:./data/easel.db";
  if (url.startsWith("file:")) mkdirSync(dirname(url.slice("file:".length)), { recursive: true });
  const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN || undefined });
  await client.batch(SCHEMA, "write");
  return client;
}

export async function listChats(owner: string): Promise<ChatSummary[]> {
  const { rows } = await (await db()).execute({
    sql: `SELECT id, title, updated_at FROM chats WHERE owner = ? ORDER BY updated_at DESC LIMIT 200`,
    args: [owner],
  });
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    updatedAt: Number(r.updated_at),
  }));
}

export async function ownsChat(owner: string, chatId: string): Promise<boolean> {
  const { rows } = await (await db()).execute({
    sql: `SELECT 1 FROM chats WHERE id = ? AND owner = ?`,
    args: [chatId, owner],
  });
  return rows.length > 0;
}

export async function listTurns(owner: string, chatId: string): Promise<TurnRow[]> {
  const { rows } = await (await db()).execute({
    sql: `SELECT * FROM turns WHERE chat_id = ? AND owner = ? ORDER BY created_at, rowid`,
    args: [chatId, owner],
  });
  return rows.map(toRow);
}

export async function getTurn(owner: string, id: string): Promise<TurnRow | null> {
  const { rows } = await (await db()).execute({
    sql: `SELECT * FROM turns WHERE id = ? AND owner = ?`,
    args: [id, owner],
  });
  return rows[0] ? toRow(rows[0]) : null;
}

/** Record an accepted message. Safe to repeat: a retried send returns the same response ID. */
export async function addTurn(owner: string, prompt: Prompt, response: AgentResponse) {
  const now = Date.now();
  const chatId = response.fal.conversation_id;
  await (await db()).batch(
    [
      {
        sql: `INSERT INTO chats (id, owner, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at`,
        args: [chatId, owner, toTitle(prompt), now, now],
      },
      {
        sql: `INSERT INTO turns (id, chat_id, owner, prompt, response, created_at)
              VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        args: [response.id, chatId, owner, JSON.stringify(prompt), JSON.stringify(response), now],
      },
    ],
    "write",
  );
}

export async function saveResponse(response: AgentResponse) {
  await (await db()).execute({
    sql: `UPDATE turns SET response = ? WHERE id = ?`,
    args: [JSON.stringify(response), response.id],
  });
}

export async function saveAnswer(turnId: string, requestId: string, saved: SavedAnswer) {
  await (await db()).execute({
    sql: `UPDATE turns SET answers = json_patch(answers, ?) WHERE id = ?`,
    args: [JSON.stringify({ [requestId]: saved }), turnId],
  });
}

/** Messages sent in the last 24 hours, by this visitor and by everyone. */
export async function countRecent(owner: string): Promise<{ mine: number; everyone: number }> {
  const { rows } = await (await db()).execute({
    sql: `SELECT COUNT(*) AS everyone, COALESCE(SUM(owner = ?), 0) AS mine
          FROM turns WHERE created_at > ?`,
    args: [owner, Date.now() - 24 * 60 * 60 * 1000],
  });
  return { mine: Number(rows[0].mine), everyone: Number(rows[0].everyone) };
}

function toRow(row: Record<string, unknown>): TurnRow {
  return {
    id: String(row.id),
    chatId: String(row.chat_id),
    prompt: JSON.parse(String(row.prompt)),
    response: JSON.parse(String(row.response)),
    answers: JSON.parse(String(row.answers)),
  };
}

function toTitle(prompt: Prompt): string {
  const text = prompt.text.replace(/\s+/g, " ").trim() || prompt.attachments[0]?.name || "New chat";
  return text.length > 60 ? `${text.slice(0, 59).trimEnd()}…` : text;
}
