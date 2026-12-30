import { describe, expect, test } from "bun:test";

import { canManageTasks, resolveTier, surfaceOf } from "./tier";

const OWNER_ID = 111;

describe("resolveTier", () => {
  test("the env owner outranks anything the db says", () => {
    expect(
      resolveTier({ ownerId: OWNER_ID, stored: "member", userId: OWNER_ID })
    ).toBe("owner");
  });
});

describe("surfaceOf", () => {
  test("a private chat is private whatever its id", () => {
    expect(
      surfaceOf({ chatId: 222, chatType: "private", workspaceChatId: -100 })
    ).toBe("private");
  });
});

describe("tier predicates", () => {
  test("owner and executor may manage recurring tasks", () => {
    expect(canManageTasks("owner")).toBe(true);
    expect(canManageTasks("executor")).toBe(true);
    expect(canManageTasks("member")).toBe(false);
    expect(canManageTasks("guest")).toBe(false);
  });
});
