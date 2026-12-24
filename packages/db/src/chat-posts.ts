import { Clock, Context, Effect, Layer, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { persistence } from "./errors";
import { Millis } from "./schema";

/** What posted: a recurring task, a reminder, or a client of the HTTP API. */
const POST_SOURCES = ["api", "reminder", "task"] as const;

/** Who posted a message: the kind, and the task's title or the API key's name. */
export interface PostSource {
  readonly name: string;
  readonly source: (typeof POST_SOURCES)[number];
}

const ChatPostRow = Schema.Struct({
  messageId: Schema.Int,
  name: Schema.String,
  postedAt: Millis,
  source: Schema.Literals(POST_SOURCES),
  text: Schema.String,
});

/** One post the conversation has not been told about. */
export type ChatPost = typeof ChatPostRow.Type;

const Place = Schema.Struct({
  chatId: Schema.Int,
  threadId: Schema.NullOr(Schema.Int),
});

const ChatPostWrite = Schema.Struct({
  ...Place.fields,
  messageId: Schema.Int,
  name: Schema.String,
  postedAt: Millis,
  source: Schema.Literals(POST_SOURCES),
  text: Schema.String,
});

const DAY_MS = 86_400_000;
const KEEP_DAYS = 7;
const KEEP_MS = KEEP_DAYS * DAY_MS;

const make = Effect.gen(function* makeChatPostsRepo() {
  const sql = yield* SqlClient.SqlClient;

  const purge = SqlSchema.void({
    Request: Millis,
    execute: (before) =>
      sql`DELETE FROM chat_posts WHERE posted_at < ${before}`,
  });

  const dropSame = SqlSchema.void({
    Request: ChatPostWrite,
    execute: (row) =>
      sql`DELETE FROM chat_posts
          WHERE chat_id = ${row.chatId} AND thread_id IS ${row.threadId}
            AND source = ${row.source} AND name = ${row.name}
            AND text = ${row.text}`,
  });

  const insert = SqlSchema.void({
    Request: ChatPostWrite,
    execute: (row) =>
      sql`INSERT INTO chat_posts
            (chat_id, thread_id, message_id, source, name, text, posted_at)
          VALUES (${row.chatId}, ${row.threadId}, ${row.messageId},
            ${row.source}, ${row.name}, ${row.text}, ${row.postedAt})`,
  });

  const waiting = SqlSchema.findAll({
    Request: Schema.Struct({ ...Place.fields, since: Millis }),
    Result: ChatPostRow,
    execute: ({ chatId, since, threadId }) =>
      sql`SELECT message_id AS messageId, source, name, text,
            posted_at AS postedAt
          FROM chat_posts
          WHERE chat_id = ${chatId} AND thread_id IS ${threadId}
            AND posted_at >= ${since}
          ORDER BY id`,
  });

  const clear = SqlSchema.void({
    Request: Place,
    execute: ({ chatId, threadId }) =>
      sql`DELETE FROM chat_posts
          WHERE chat_id = ${chatId} AND thread_id IS ${threadId}`,
  });

  /**
   * Keep a post until its conversation is told. A repeat of the same words
   * (a reminder nobody answered) replaces the earlier one.
   */
  const add = Effect.fn("ChatPostsRepo.add")(
    function* add(entry: Omit<typeof ChatPostWrite.Type, "postedAt">) {
      const postedAt = yield* Clock.currentTimeMillis;
      const row = { ...entry, postedAt };
      yield* purge(postedAt - KEEP_MS);
      yield* dropSame(row);
      yield* insert(row);
    },
    sql.withTransaction,
    persistence("ChatPostsRepo.add")
  );

  /** Hand over a chat's waiting posts, oldest first; each is handed over once. */
  const take = Effect.fn("ChatPostsRepo.take")(
    function* take(place: typeof Place.Type) {
      const now = yield* Clock.currentTimeMillis;
      const posts = yield* waiting({ ...place, since: now - KEEP_MS });
      yield* clear(place);
      return posts;
    },
    sql.withTransaction,
    persistence("ChatPostsRepo.take")
  );

  return { add, take } as const;
});

/**
 * Messages the bot posted into a chat outside its conversation
 * (`chat_posts`): the conversation's session never saw them, so its next turn
 * is told. A row lives until then, a week at most.
 */
export class ChatPostsRepo extends Context.Service<
  ChatPostsRepo,
  Effect.Success<typeof make>
>()("@workspace/db/ChatPostsRepo") {
  static readonly layer = Layer.effect(ChatPostsRepo, make);
}
