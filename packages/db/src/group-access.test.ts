import { describe, expect, test } from "bun:test";

import { Effect } from "effect";

import { GroupsRepo } from "./groups";
import { makeTestDb } from "./testing";

const CHAT = -100;

const withGroups = async <A, E>(
  body: (groups: GroupsRepo["Service"]) => Effect.Effect<A, E>
) => {
  const db = makeTestDb();
  try {
    return await db.run(
      Effect.gen(function* run() {
        return yield* body(yield* GroupsRepo);
      }).pipe(Effect.provide(GroupsRepo.layer))
    );
  } finally {
    db.cleanup();
  }
};

describe("group access", () => {
  test("a group is a guest by default, seen or not", async () => {
    const levels = await withGroups((groups) =>
      Effect.gen(function* defaults() {
        const unseen = yield* groups.accessOf(CHAT);
        yield* groups.remember({ chatId: CHAT, ownerPresent: true });
        return { seen: yield* groups.accessOf(CHAT), unseen };
      })
    );
    expect(levels).toEqual({ seen: "guest", unseen: "guest" });
  });

  test("a raised level survives a presence check and goes with the group", async () => {
    const levels = await withGroups((groups) =>
      Effect.gen(function* raised() {
        yield* groups.setAccess({ access: "executor", chatId: CHAT });
        yield* groups.remember({ chatId: CHAT, ownerPresent: true });
        const kept = yield* groups.accessOf(CHAT);
        const listed = yield* groups.listRaised();
        yield* groups.forget(CHAT);
        return { forgotten: yield* groups.accessOf(CHAT), kept, listed };
      })
    );
    expect(levels).toEqual({
      forgotten: "guest",
      kept: "executor",
      listed: [{ access: "executor", chatId: CHAT }],
    });
  });

  test("lowering to guest clears the stored level", async () => {
    const levels = await withGroups((groups) =>
      Effect.gen(function* lowered() {
        yield* groups.setAccess({ access: "executor", chatId: CHAT });
        yield* groups.setAccess({ access: "guest", chatId: CHAT });
        return {
          level: yield* groups.accessOf(CHAT),
          listed: yield* groups.listRaised(),
        };
      })
    );
    expect(levels).toEqual({ level: "guest", listed: [] });
  });
});
