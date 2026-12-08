import { describe, expect, test } from "bun:test";

import type { Message } from "grammy/types";

import { reachesForRecentFiles } from "./group-recent-files";

const CHAT = { id: -100, title: "Trip", type: "supergroup" } as const;

const message = (fields: Partial<Message> = {}): Message => ({
  chat: CHAT,
  date: 0,
  message_id: 1,
  ...fields,
});

const photo = message({
  photo: [{ file_id: "p", file_unique_id: "u", height: 1, width: 1 }],
});

describe("reachesForRecentFiles", () => {
  test("a message with no file and no reply reaches back", () => {
    expect(reachesForRecentFiles({})).toBe(true);
  });

  test("a reply to words alone reaches back", () => {
    expect(reachesForRecentFiles({ replied: message({ text: "hi" }) })).toBe(
      true
    );
  });

  test("a message carrying its own file does not", () => {
    const upload = {
      caption: "what is this?",
      files: [
        { fileId: "p", filename: "photo_1.jpg", kind: "photo", messageId: 1 },
      ],
    } as const;
    expect(reachesForRecentFiles({ upload })).toBe(false);
  });

  test("a reply to a photo, a document or a video does not", () => {
    const document = message({
      document: { file_id: "d", file_name: "a.pdf", file_unique_id: "u" },
    });
    expect(reachesForRecentFiles({ replied: photo })).toBe(false);
    expect(reachesForRecentFiles({ replied: document })).toBe(false);
    expect(
      reachesForRecentFiles({
        replied: message({
          video: {
            duration: 1,
            file_id: "v",
            file_unique_id: "u",
            height: 1,
            width: 1,
          },
        }),
      })
    ).toBe(false);
  });
});
