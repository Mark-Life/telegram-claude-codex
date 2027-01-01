import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

import type { Migration } from "../runner";

/**
 * Which files a run already received (`file_given_at`), so a later question
 * takes only the rest, and which album a message belongs to (`album_id`,
 * Telegram's `media_group_id`), so a reply to one item reaches them all. New
 * nullable columns; an older build after a rollback never reads them.
 */
export const groupFileDelivery: Migration = {
  name: "20270101-group-file-delivery",
  run: Effect.gen(function* groupFileDeliveryMigration() {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`ALTER TABLE group_messages ADD COLUMN file_given_at INTEGER`;
    yield* sql`ALTER TABLE group_messages ADD COLUMN album_id TEXT`;
    yield* sql`CREATE INDEX IF NOT EXISTS group_messages_album_idx
      ON group_messages (chat_id, album_id) WHERE album_id IS NOT NULL`;
  }),
};
