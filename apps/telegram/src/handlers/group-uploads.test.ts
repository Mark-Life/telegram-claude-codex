import { describe, expect, test } from "bun:test";

import type { Message } from "grammy/types";

import { groupFileOf, groupFilesMarker } from "./group-uploads";
import type { GroupFile } from "./group-uploads";
import { inlineTypeOf } from "./uploads";

const CHAT = { id: -100, title: "Trip", type: "supergroup" } as const;
const MEDIA = { file_id: "f", file_size: 10, file_unique_id: "u" };
const SCREEN = { duration: 1, height: 1, width: 1 };

const message = (fields: Partial<Message>): Message => ({
  chat: CHAT,
  date: 0,
  message_id: 7,
  ...fields,
});

const file = (kind: GroupFile["kind"], filename = `${kind}_1`): GroupFile => ({
  fileId: "f",
  filename,
  kind,
  messageId: 1,
});

describe("groupFileOf", () => {
  test("reads every kind of file, with a name when Telegram gives none", () => {
    const cases: [Partial<Message>, GroupFile["kind"], string][] = [
      [{ photo: [{ ...MEDIA, height: 1, width: 1 }] }, "photo", "photo_7.jpg"],
      [{ document: { ...MEDIA, file_name: "a.pdf" } }, "document", "a.pdf"],
      [
        {
          animation: { ...MEDIA, ...SCREEN },
          document: { ...MEDIA, file_name: "a.gif.mp4" },
        },
        "animation",
        "animation_7.mp4",
      ],
      [{ video: { ...MEDIA, ...SCREEN } }, "video", "video_7.mp4"],
      [
        { video_note: { ...MEDIA, duration: 1, length: 1 } },
        "video_note",
        "video_note_7.mp4",
      ],
      [
        { audio: { ...MEDIA, duration: 1, mime_type: "audio/mpeg" } },
        "audio",
        "audio_7.mpeg",
      ],
      [{ voice: { ...MEDIA, duration: 1 } }, "voice", "voice_7.ogg"],
    ];
    for (const [fields, kind, filename] of cases) {
      expect(groupFileOf(message(fields))).toMatchObject({
        fileId: "f",
        fileSize: 10,
        filename,
        kind,
        messageId: 7,
      });
    }
  });

  test("a message with no file has none", () => {
    expect(groupFileOf(message({ text: "hi" }))).toBeUndefined();
  });
});

describe("groupFilesMarker", () => {
  test("counts unnamed kinds and names documents and audio", () => {
    expect(
      groupFilesMarker([
        file("photo"),
        file("photo"),
        file("document", "a.pdf"),
        file("animation"),
        file("video"),
        file("video"),
        file("video_note"),
        file("audio", "song.mp3"),
        file("voice"),
      ])
    ).toBe(
      "[photo ×2] [document: a.pdf] [gif] [video ×2] [video note] [audio: song.mp3] [voice]"
    );
  });
});

describe("inlineTypeOf", () => {
  test("only photos and image documents go inline", () => {
    expect(inlineTypeOf({ kind: "photo" })).toBe("image/jpeg");
    expect(inlineTypeOf({ kind: "document", mimeType: "image/png" })).toBe(
      "image/png"
    );
    expect(inlineTypeOf({ kind: "animation", mimeType: "video/mp4" })).toBe(
      undefined
    );
    expect(inlineTypeOf({ kind: "video", mimeType: "image/png" })).toBe(
      undefined
    );
  });
});
