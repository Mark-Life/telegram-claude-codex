import { describe, expect, test } from "bun:test";

import { messageLink } from "./group-links";

const supergroup = {
  chatId: -1_001_234_567_890,
  chatType: "supergroup",
  isForum: false,
};

describe("messageLink", () => {
  test("a private supergroup links through t.me/c without -100", () => {
    expect(messageLink(supergroup)).toBe(
      "https://t.me/c/1234567890/{message_id}"
    );
  });

  test("a public supergroup links by its username", () => {
    expect(messageLink({ ...supergroup, username: "team" })).toBe(
      "https://t.me/team/{message_id}"
    );
  });

  test("a forum adds the topic", () => {
    expect(messageLink({ ...supergroup, isForum: true })).toBe(
      "https://t.me/c/1234567890/{topic_id}/{message_id}"
    );
    expect(
      messageLink({ ...supergroup, isForum: true, username: "team" })
    ).toBe("https://t.me/team/{topic_id}/{message_id}");
  });

  test("a basic group has no link", () => {
    expect(
      messageLink({ chatId: -4567, chatType: "group", isForum: false })
    ).toBeUndefined();
  });
});
