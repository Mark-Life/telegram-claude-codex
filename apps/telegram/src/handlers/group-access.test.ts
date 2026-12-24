import { describe, expect, test } from "bun:test";

import type { AccessInfo } from "../access/context";
import type { GroupAccess } from "../db";
import { t } from "../i18n";
import { confirmGroupAccess, groupAccessCommand } from "./group-access";

const CHAT = -100;

const makeStore = (start: GroupAccess = "guest") => {
  const writes: { access: GroupAccess; chatId: number }[] = [];
  return {
    store: {
      read: async () => await Promise.resolve(start),
      write: async (input: { access: GroupAccess; chatId: number }) => {
        writes.push(input);
        await Promise.resolve();
      },
    },
    writes,
  };
};

const inGroup = (tier: AccessInfo["tier"]): AccessInfo => ({
  surface: "group",
  tier,
});

describe("/groupaccess", () => {
  test("only the owner may change a group's level", async () => {
    for (const tier of ["executor", "member", "guest"] as const) {
      const { store, writes } = makeStore();
      // oxlint-disable-next-line no-await-in-loop -- one tier at a time
      const reply = await groupAccessCommand(
        { access: inGroup(tier), chatId: CHAT, word: "guest" },
        store
      );
      // oxlint-disable-next-line no-await-in-loop -- one tier at a time
      const raised = await confirmGroupAccess(
        {
          access: inGroup(tier),
          chatId: CHAT,
          level: "executor",
          pressedIn: CHAT,
        },
        store
      );
      expect(reply.text).toBe(t().notForYou);
      expect(raised).toBe(false);
      expect(writes).toEqual([]);
    }
  });

  test("raising asks first, and only the owner's press in that group raises", async () => {
    const { store, writes } = makeStore();
    const reply = await groupAccessCommand(
      { access: inGroup("owner"), chatId: CHAT, word: "executor" },
      store
    );
    expect(reply).toEqual({
      kind: "confirm",
      level: "executor",
      text: t().groupAccess.warning.executor,
    });
    expect(writes).toEqual([]);
    expect(
      await confirmGroupAccess(
        {
          access: inGroup("owner"),
          chatId: CHAT,
          level: "executor",
          pressedIn: -200,
        },
        store
      )
    ).toBe(false);
    expect(
      await confirmGroupAccess(
        {
          access: inGroup("owner"),
          chatId: CHAT,
          level: "executor",
          pressedIn: CHAT,
        },
        store
      )
    ).toBe(true);
    expect(writes).toEqual([{ access: "executor", chatId: CHAT }]);
  });

  test("lowering needs no warning; a bare command shows the level", async () => {
    const { store, writes } = makeStore("executor");
    const shown = await groupAccessCommand(
      { access: inGroup("owner"), chatId: CHAT, word: "" },
      store
    );
    const lowered = await groupAccessCommand(
      { access: inGroup("owner"), chatId: CHAT, word: "guest" },
      store
    );
    expect(shown.text).toBe(t().groupAccess.current.executor);
    expect(lowered.text).toBe(t().groupAccess.lowered);
    expect(writes).toEqual([{ access: "guest", chatId: CHAT }]);
  });

  test("works only in a group", async () => {
    const { store, writes } = makeStore();
    const reply = await groupAccessCommand(
      {
        access: { surface: "workspace", tier: "owner" },
        chatId: CHAT,
        word: "executor",
      },
      store
    );
    expect(reply.text).toBe(t().workspace.onlyInGroup);
    expect(writes).toEqual([]);
  });
});
