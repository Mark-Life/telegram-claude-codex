import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { runChatQuery } from "./chat-query";
import { buildSnapshot, readOnlyStatement } from "./chat-snapshot";

const CHAT_ID = -1_001_234_567_890;
const at = (iso: string) => Date.parse(iso);

const dir = mkdtempSync(path.join(tmpdir(), "chat-query-test-"));
afterAll(() => {
  rmSync(dir, { force: true, recursive: true });
});
const snapshotPath = path.join(dir, "chat.db");
buildSnapshot({
  messages: [
    {
      chatId: CHAT_ID,
      createdAt: at("2026-12-10T09:00:00Z"),
      from: "Аня",
      messageId: 1,
      text: "В таблице сто строк",
    },
    {
      chatId: CHAT_ID,
      createdAt: at("2026-12-10T09:05:00Z"),
      file: {
        fileId: "f1",
        filename: "base.xlsx",
        kind: "document",
      },
      from: "Иван",
      messageId: 2,
      replyToMessageId: 1,
      text: "[document: base.xlsx] ВСЁ СВЕРЕНО",
    },
  ],
  path: snapshotPath,
});

const rows = async (sql: string) => {
  const answer = await runChatQuery({ snapshotPath, sql });
  if ("error" in answer) {
    throw new Error(answer.error);
  }
  return answer.rows;
};

describe("chat query", () => {
  test("reads messages with their time, reply and file", async () => {
    expect(
      await rows(
        "SELECT id, at, sender, reply_to, file_name FROM messages ORDER BY id"
      )
    ).toEqual([
      [1, "2026-12-10 09:00:00", "Аня", null, null],
      [2, "2026-12-10 09:05:00", "Иван", 1, "base.xlsx"],
    ]);
  });

  test("finds words in any case through the full-text index", async () => {
    expect(
      await rows(
        "SELECT m.id FROM messages m JOIN messages_fts ON messages_fts.rowid = m.id WHERE messages_fts MATCH 'сверено'"
      )
    ).toEqual([[2]]);
  });

  test("refuses anything but one read", async () => {
    for (const sql of [
      "ATTACH DATABASE '/tmp/bot.db' AS bot",
      "SELECT 1; ATTACH DATABASE 'x.db' AS x",
      "PRAGMA table_info(messages)",
      "VACUUM INTO '/tmp/copy.db'",
      "DELETE FROM messages",
      "SELECT $a(')) ; ATTACH DATABASE '/tmp/x.db' AS y --'",
      "SELECT * FROM messages WHERE id = ?",
      "SELECT 1) UNION SELECT 2 --\u0000",
    ]) {
      expect(readOnlyStatement(sql).ok).toBe(false);
    }
    expect(readOnlyStatement("SELECT ';' AS semi -- trailing; note").ok).toBe(
      true
    );
    expect(
      await runChatQuery({
        snapshotPath,
        sql: "WITH x AS (SELECT 1) DELETE FROM messages",
      })
    ).toHaveProperty("error");
    expect(await rows("SELECT count(*) FROM messages; -- done")).toEqual([[2]]);
  });

  test("cuts rows to the limit and says so", async () => {
    const answer = await runChatQuery({
      limits: { maxRows: 3 },
      snapshotPath,
      sql: "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n LIMIT 10) SELECT x FROM n",
    });
    expect(answer).toEqual({
      columns: ["x"],
      rows: [[1], [2], [3]],
      truncated: true,
    });
  });

  test("stops a query that runs too long", async () => {
    const answer = await runChatQuery({
      limits: { timeoutMs: 500 },
      snapshotPath,
      sql: "WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n) SELECT count(*) FROM n",
    });
    expect(answer).toEqual({
      error: "The query ran longer than 0.5 s and was stopped.",
    });
  });

  test("refuses a row too wide to send", async () => {
    const columns = Array.from(
      { length: 41 },
      (_, index) => `${index} AS c${index}`
    );
    expect(
      await runChatQuery({ snapshotPath, sql: `SELECT ${columns.join(", ")}` })
    ).toEqual({ error: "Select at most 40 columns." });
  });

  test.skipIf(process.platform !== "linux")(
    "a query that takes too much memory fails, the bot does not",
    async () => {
      const answer = await runChatQuery({
        snapshotPath,
        sql: "SELECT length(printf('%.900000000c', 'x'))",
      });
      expect(answer).toHaveProperty("error");
    }
  );
});
