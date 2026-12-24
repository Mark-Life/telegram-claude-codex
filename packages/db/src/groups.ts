import { Clock, Context, Effect, Layer, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { persistence } from "./errors";
import { Millis } from "./schema";

/** How long a presence check is trusted before the group is checked again. */
const HOURS_PER_DAY = 24;
const MS_PER_HOUR = 3_600_000;
export const PRESENCE_TTL_MS = HOURS_PER_DAY * MS_PER_HOUR;

/** Cached answer to "is the owner still in this group?". */
export const GroupEntrySchema = Schema.Struct({
  chatId: Schema.Int,
  checkedAt: Millis,
  ownerPresent: Schema.BooleanFromBit,
});

export type GroupEntry = typeof GroupEntrySchema.Type;

/** The `groups` row: the entry under its column names, `owner_present` a bit. */
const GroupRow = GroupEntrySchema.pipe(
  Schema.encodeKeys({
    chatId: "chat_id",
    checkedAt: "checked_at",
    ownerPresent: "owner_present",
  })
);

/**
 * How much a group's runs may do. `guest` is the default light run, stored
 * as NULL; `owner` gives the owner's own runs there the owner's profile and
 * leaves everyone else's light; `executor` gives every run there the
 * executor's profile.
 */
export const GROUP_ACCESS = ["guest", "owner", "executor"] as const;

export type GroupAccess = (typeof GROUP_ACCESS)[number];

/** A stored level this build does not know reads as the default. */
const accessOfStored = (stored: string | null | undefined): GroupAccess =>
  GROUP_ACCESS.find((level) => level === stored) ?? "guest";

/** True when a cached check is old enough to be worth repeating. */
export const isStale = (entry: GroupEntry, now: number) =>
  now - entry.checkedAt >= PRESENCE_TTL_MS;

const make = Effect.gen(function* makeGroupsRepo() {
  const sql = yield* SqlClient.SqlClient;

  const selectOne = SqlSchema.findOneOption({
    Request: Schema.Int,
    Result: GroupRow,
    execute: (chatId) =>
      sql`SELECT chat_id, owner_present, checked_at FROM groups
          WHERE chat_id = ${chatId}`,
  });
  const upsert = SqlSchema.void({
    Request: GroupRow,
    execute: (row) =>
      sql`INSERT INTO groups (chat_id, owner_present, checked_at)
          VALUES (${row.chat_id}, ${row.owner_present}, ${row.checked_at})
          ON CONFLICT(chat_id) DO UPDATE SET
            owner_present = excluded.owner_present,
            checked_at = excluded.checked_at`,
  });
  const remove = SqlSchema.void({
    Request: Schema.Int,
    execute: (chatId) => sql`DELETE FROM groups WHERE chat_id = ${chatId}`,
  });

  const selectAccess = SqlSchema.findOneOption({
    Request: Schema.Int,
    Result: Schema.Struct({ access: Schema.NullOr(Schema.String) }),
    execute: (chatId) =>
      sql`SELECT access FROM groups WHERE chat_id = ${chatId}`,
  });
  const selectRaised = SqlSchema.findAll({
    Request: Schema.Void,
    Result: Schema.Struct({ access: Schema.String, chat_id: Schema.Int }),
    execute: () =>
      sql`SELECT chat_id, access FROM groups WHERE access IS NOT NULL
          ORDER BY chat_id`,
  });
  const upsertAccess = SqlSchema.void({
    Request: Schema.Struct({
      access: Schema.NullOr(Schema.String),
      chat_id: Schema.Int,
      checked_at: Schema.Number,
    }),
    execute: (row) =>
      sql`INSERT INTO groups (chat_id, owner_present, checked_at, access)
          VALUES (${row.chat_id}, 1, ${row.checked_at}, ${row.access})
          ON CONFLICT(chat_id) DO UPDATE SET access = excluded.access`,
  });

  /** A group's access level; the default when it has no row or none set. */
  const accessOf = Effect.fn("GroupsRepo.accessOf")(function* accessOf(
    chatId: number
  ) {
    const row = yield* selectAccess(chatId);
    return accessOfStored(Option.getOrUndefined(row)?.access);
  }, persistence("GroupsRepo.accessOf"));

  /**
   * Set a group's access level. Only the owner sets it, from inside the
   * group, so a missing row is created as owner-present.
   */
  const setAccess = Effect.fn("GroupsRepo.setAccess")(
    function* setAccess(input: { access: GroupAccess; chatId: number }) {
      const checkedAt = yield* Clock.currentTimeMillis;
      yield* upsertAccess({
        access: input.access === "guest" ? null : input.access,
        chat_id: input.chatId,
        checked_at: checkedAt,
      });
    },
    persistence("GroupsRepo.setAccess")
  );

  /** Every group with a level set, as stored, for the access watcher. */
  const listRaised = Effect.fn("GroupsRepo.listRaised")(function* listRaised() {
    const rows = yield* selectRaised();
    return rows.map((row) => ({ access: row.access, chatId: row.chat_id }));
  }, persistence("GroupsRepo.listRaised"));

  /** The cached check for a group, none when it was never checked. */
  const get = Effect.fn("GroupsRepo.get")(function* get(chatId: number) {
    return yield* selectOne(chatId);
  }, persistence("GroupsRepo.get"));

  /** Record a fresh presence check, stamped now. */
  const remember = Effect.fn("GroupsRepo.remember")(function* remember(
    entry: Pick<GroupEntry, "chatId" | "ownerPresent">
  ) {
    const checkedAt = yield* Clock.currentTimeMillis;
    yield* upsert({
      chatId: entry.chatId,
      checkedAt,
      ownerPresent: entry.ownerPresent,
    });
  }, persistence("GroupsRepo.remember"));

  /** Forget a group entirely (the bot left it). */
  const forget = Effect.fn("GroupsRepo.forget")(function* forget(
    chatId: number
  ) {
    yield* remove(chatId);
  }, persistence("GroupsRepo.forget"));

  return { accessOf, forget, get, listRaised, remember, setAccess } as const;
});

/**
 * Owner-presence cache (`groups`). The bot only works in groups the owner is a
 * member of; asking Telegram on every message would be a round trip per
 * update, so the answer is cached and re-checked once a day.
 *
 * Transactions live only inside repositories. Never run the bridge, Telegram
 * or an agent inside `withTransaction`: the transaction holds the client's only
 * permit, so it would stall every other query in the process.
 */
export class GroupsRepo extends Context.Service<
  GroupsRepo,
  Effect.Success<typeof make>
>()("@workspace/db/GroupsRepo") {
  static readonly layer = Layer.effect(GroupsRepo, make);
}
