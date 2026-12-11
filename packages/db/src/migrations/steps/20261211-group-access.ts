import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

import type { Migration } from "../runner";

/**
 * The access level the owner gave a group: NULL is the default light run,
 * `executor` runs it on the executor's profile. A new nullable column; an
 * older build never reads it, and the row goes when the bot leaves.
 */
export const groupAccess: Migration = {
  name: "20261211-group-access",
  run: Effect.gen(function* groupAccessMigration() {
    const sql = yield* SqlClient.SqlClient;
    yield* sql`ALTER TABLE groups ADD COLUMN access TEXT`;
  }),
};
