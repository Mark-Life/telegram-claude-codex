import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

import { GroupMemoryRepo } from "./group-memory";
import type { GroupMemoryMessage } from "./group-memory";
import { ALBUM_ITEM_KIND } from "./group-memory-files";
import type { GroupRecentFilesQuery } from "./group-memory-files";
import { makeTestDb } from "./testing";
import type { TestDb } from "./testing";

const CHAT = -100;
const BOT = 900;
const ANNA = 1;
const IVAN = 2;
const MINUTE = 60_000;
const NOW = 100 * MINUTE;

const photo = (messageId: number) => ({
  fileId: `photo-${messageId}`,
  fileSize: 1000,
  filename: `photo_${messageId}.jpg`,
  kind: "photo" as const,
});

const message = (
  messageId: number,
  fields: Partial<GroupMemoryMessage> = {}
): GroupMemoryMessage => ({
  chatId: CHAT,
  createdAt: NOW,
  from: "Anna",
  messageId,
  senderId: ANNA,
  sentAt: NOW,
  text: "[photo]",
  ...fields,
});

const query = (
  fields: Partial<GroupRecentFilesQuery> = {}
): GroupRecentFilesQuery => ({
  botId: BOT,
  chatId: CHAT,
  limit: 10,
  messageId: 100,
  senderId: ANNA,
  since: NOW - 10 * MINUTE,
  ...fields,
});

let db: TestDb;
beforeEach(() => {
  db = makeTestDb();
});
afterEach(() => {
  db.cleanup();
});

/** Record `messages`, then return the message ids `recentFiles` picks. */
const pick = async (
  messages: readonly GroupMemoryMessage[],
  fields: Partial<GroupRecentFilesQuery> = {}
) =>
  await db.run(
    Effect.gen(function* pickFiles() {
      const memory = yield* GroupMemoryRepo;
      yield* Effect.forEach(messages, (entry) => memory.record(entry));
      const files = yield* memory.recentFiles(query(fields));
      return files.map((file) => file.messageId);
    }).pipe(Effect.provide(GroupMemoryRepo.layer))
  );

describe("group message files", () => {
  test("a file round-trips through list and search", async () => {
    const document = {
      fileId: "doc-1",
      fileSize: 2048,
      filename: "plan.pdf",
      kind: "document" as const,
      mimeType: "application/pdf",
    };
    const read = await db.run(
      Effect.gen(function* roundTrip() {
        const memory = yield* GroupMemoryRepo;
        yield* memory.record(message(1, { file: document }));
        yield* memory.record(message(2, { text: "no file" }));
        const listed = yield* memory.list(CHAT, 10);
        const found = yield* memory.searchMessages({ chatId: CHAT, limit: 5 });
        return { found, listed };
      }).pipe(Effect.provide(GroupMemoryRepo.layer))
    );
    expect(read.listed.map((entry) => entry.file)).toEqual([
      document,
      undefined,
    ]);
    expect(read.found.find((entry) => entry.messageId === 1)?.file).toEqual(
      document
    );
  });

  test("every kind round-trips, and an unknown stored kind reads as no file", async () => {
    const video = {
      fileId: "video-1",
      fileSize: 4096,
      filename: "video_1.mp4",
      kind: "video" as const,
      mimeType: "video/mp4",
    };
    const read = await db.run(
      Effect.gen(function* kinds() {
        const memory = yield* GroupMemoryRepo;
        const sql = yield* SqlClient.SqlClient;
        yield* memory.record(message(1, { file: video, text: "[video]" }));
        yield* memory.record(message(2, { file: photo(2) }));
        yield* sql`UPDATE group_messages SET file_kind = 'hologram' WHERE message_id = 2`;
        const listed = yield* memory.list(CHAT, 10);
        const files = yield* memory.recentFiles(query());
        return { files, listed: listed.map((entry) => entry.file) };
      }).pipe(Effect.provide(GroupMemoryRepo.layer))
    );
    expect(read.listed).toEqual([video, undefined]);
    expect(read.files).toEqual([{ ...video, messageId: 1 }]);
  });

  test("an album item keeps its file but stays out of list and search", async () => {
    const read = await db.run(
      Effect.gen(function* albumItems() {
        const memory = yield* GroupMemoryRepo;
        yield* memory.record(
          message(1, { file: photo(1), text: "[photo ×2]" })
        );
        yield* memory.record(
          message(2, { file: photo(2), kind: ALBUM_ITEM_KIND })
        );
        const listed = yield* memory.list(CHAT, 10);
        const found = yield* memory.searchMessages({
          chatId: CHAT,
          limit: 5,
          query: "photo",
        });
        const files = yield* memory.recentFiles(query());
        return {
          files: files.map((file) => file.messageId),
          found: found.map((entry) => entry.messageId),
          listed: listed.map((entry) => entry.messageId),
        };
      }).pipe(Effect.provide(GroupMemoryRepo.layer))
    );
    expect(read).toEqual({ files: [1, 2], found: [1], listed: [1] });
  });

  test("picks the sender's own files, oldest first", async () => {
    const picked = await pick([
      message(1, { file: photo(1) }),
      message(2, { file: photo(2), from: "Ivan", senderId: IVAN }),
      message(3, { text: "words only" }),
      message(4, { file: photo(4) }),
    ]);
    expect(picked).toEqual([1, 4]);
  });

  test("keeps only files sent within the window", async () => {
    const picked = await pick([
      message(1, { file: photo(1), sentAt: NOW - 11 * MINUTE }),
      message(2, { file: photo(2), sentAt: NOW - 9 * MINUTE }),
    ]);
    expect(picked).toEqual([2]);
  });

  test("keeps only files sent after the bot's last answer", async () => {
    const picked = await pick([
      message(1, { file: photo(1) }),
      message(2, { from: "Bot", senderId: BOT, text: "answer" }),
      message(3, { file: photo(3) }),
    ]);
    expect(picked).toEqual([3]);
  });

  test("ignores the addressed message and anything after it", async () => {
    const picked = await pick(
      [message(1, { file: photo(1) }), message(5, { file: photo(5) })],
      { messageId: 5 }
    );
    expect(picked).toEqual([1]);
  });

  test("stays inside its forum topic, or outside every topic", async () => {
    const messages = [
      message(1, { file: photo(1) }),
      message(2, { file: photo(2), threadId: 7 }),
      message(3, { file: photo(3), threadId: 8 }),
      message(4, { from: "Bot", senderId: BOT, text: "answer", threadId: 8 }),
    ];
    expect(await pick(messages, { threadId: 7 })).toEqual([2]);
    expect(await pick(messages, { threadId: 8 })).toEqual([]);
    expect(await pick(messages)).toEqual([1]);
  });

  test("keeps the newest files up to the cap", async () => {
    const picked = await pick(
      [1, 2, 3, 4].map((id) => message(id, { file: photo(id) })),
      { limit: 2 }
    );
    expect(picked).toEqual([3, 4]);
  });
});
