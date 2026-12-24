import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

import type { Migration } from "../runner";

/**
 * What the bot posted into a chat outside that chat's own conversation, kept
 * until the conversation's next turn is told. A new table; an older build
 * never reads it.
 */
export const chatPosts: Migration = {
  name: "20261224-chat-posts",
  run: Effect.gen(function* chatPostsMigration() {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`CREATE TABLE IF NOT EXISTS chat_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id INTEGER NOT NULL,
      thread_id INTEGER,
      message_id INTEGER NOT NULL,
      source TEXT NOT NULL,
      name TEXT NOT NULL,
      text TEXT NOT NULL,
      posted_at INTEGER NOT NULL
    )`;
    yield* sql`CREATE INDEX IF NOT EXISTS chat_posts_chat
      ON chat_posts (chat_id, thread_id)`;
  }),
};
