import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

import type { Migration } from "../runner";

/**
 * The file a group message carried, so a later message can reach it:
 * Telegram's `file_id`, its kind (`photo`, `document`, `video`, `voice`…),
 * name, type and size. One row per message, so an album is one row per item. New nullable
 * columns; an older build after a rollback never reads them. The index
 * serves the look-up of one sender's recent files and of the bot's last
 * answer in a chat.
 */
export const groupMessageFiles: Migration = {
  name: "20261208-group-message-files",
  run: Effect.gen(function* groupMessageFilesMigration() {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`ALTER TABLE group_messages ADD COLUMN file_id TEXT`;
    yield* sql`ALTER TABLE group_messages ADD COLUMN file_kind TEXT`;
    yield* sql`ALTER TABLE group_messages ADD COLUMN file_name TEXT`;
    yield* sql`ALTER TABLE group_messages ADD COLUMN file_mime_type TEXT`;
    yield* sql`ALTER TABLE group_messages ADD COLUMN file_size INTEGER`;
    yield* sql`CREATE INDEX IF NOT EXISTS group_messages_sender_idx
      ON group_messages (chat_id, sender_id, message_id)`;
  }),
};
