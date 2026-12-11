import { Database } from "bun:sqlite";

import type { GroupMemoryMessage } from "@workspace/db";

/**
 * The table a group run queries: one chat's messages, copied out of the bot
 * database into a database of their own. Shown to the model as is.
 */
const MESSAGES_TABLE = `CREATE TABLE messages (
  id INTEGER PRIMARY KEY, -- Telegram message_id
  at TEXT NOT NULL,       -- UTC, 'YYYY-MM-DD HH:MM:SS'
  sender TEXT NOT NULL,
  sender_id INTEGER,
  username TEXT,
  text TEXT NOT NULL,
  reply_to INTEGER,       -- id of the message it replies to
  topic_id INTEGER,       -- forum topic id
  kind TEXT NOT NULL,     -- text, voice, ...; album_item: one more file of an album
  file_kind TEXT,         -- photo, document, video, voice, audio, animation, video_note
  file_name TEXT,
  file_mime TEXT,
  file_size INTEGER
);`;

/** The full-text index over it, any case and language. */
const MESSAGES_FTS = `CREATE VIRTUAL TABLE messages_fts USING fts5(text, sender, content='messages', content_rowid='id', tokenize='unicode61 remove_diacritics 2');`;

/** The schema as the model reads it: the index without its build options. */
export const CHAT_SCHEMA = `${MESSAGES_TABLE}
CREATE VIRTUAL TABLE messages_fts USING fts5(text, sender);`;

const sqliteTime = (millis: number) =>
  new Date(millis)
    .toISOString()
    .slice(0, "YYYY-MM-DDTHH:MM:SS".length)
    .replace("T", " ");

/** Write a database holding only these messages to `path`, a new file. */
export const buildSnapshot = (input: {
  messages: readonly GroupMemoryMessage[];
  path: string;
}) => {
  const db = new Database(input.path, { create: true });
  try {
    db.run("PRAGMA journal_mode = OFF");
    db.run(MESSAGES_TABLE);
    db.run(MESSAGES_FTS);
    const insert = db.prepare(
      `INSERT INTO messages (id, at, sender, sender_id, username, text, reply_to,
         topic_id, kind, file_kind, file_name, file_mime, file_size)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    db.transaction(() => {
      for (const message of input.messages) {
        const { file } = message;
        insert.run(
          message.messageId,
          sqliteTime(message.sentAt ?? message.createdAt),
          message.from,
          message.senderId ?? null,
          message.senderUsername ?? null,
          message.text,
          message.replyToMessageId ?? null,
          message.threadId ?? null,
          message.kind ?? "text",
          file?.kind ?? null,
          file?.filename ?? null,
          file?.mimeType ?? null,
          file?.fileSize ?? null
        );
      }
    })();
    db.run("INSERT INTO messages_fts(messages_fts) VALUES ('rebuild')");
  } finally {
    db.close();
  }
};

/** What a query may start with: a read, never ATTACH, PRAGMA or a write. */
const READ_START = /^(?:select|with|values)\b/iu;

/** A bound parameter (`?`, `:a`, `@a`, `$a`): SQLite reads `$a(...)` whole, quotes included. */
const PARAMETER = /[?:@$#]/u;

/**
 * The query with comments and quoted text blanked out, length kept, so a
 * keyword or a `;` inside them is not read as SQL. An unclosed quote or
 * comment runs to the end.
 */
const codeOnly = (sql: string) =>
  sql.replaceAll(
    /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*(?:'|$)|"(?:[^"]|"")*(?:"|$)|`(?:[^`]|``)*(?:`|$)|\[[^\]]*(?:\]|$)/gu,
    (match) => " ".repeat(match.length)
  );

/**
 * The one read-only statement in `sql`, cut before its closing `;`, or why it
 * is refused. bun:sqlite would run only the first of several statements and
 * drop the rest silently, so a second one is refused instead.
 */
export const readOnlyStatement = (
  sql: string
):
  | { readonly ok: true; readonly sql: string }
  | { readonly ok: false; readonly reason: string } => {
  if (sql.includes("\u0000")) {
    return { ok: false, reason: "The query holds a NUL character." };
  }
  const code = codeOnly(sql);
  const end = code.indexOf(";");
  if (end !== -1 && code.slice(end + 1).trim().length > 0) {
    return { ok: false, reason: "Send one statement only." };
  }
  const statement = end === -1 ? code : code.slice(0, end);
  if (PARAMETER.test(statement)) {
    return {
      ok: false,
      reason: "Write values inline; parameters are not supported.",
    };
  }
  if (!READ_START.test(statement.trim())) {
    return {
      ok: false,
      reason: "Only SELECT, WITH or VALUES queries run here.",
    };
  }
  return { ok: true, sql: end === -1 ? sql : sql.slice(0, end) };
};
