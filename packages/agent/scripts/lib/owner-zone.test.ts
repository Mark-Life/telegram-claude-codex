import { expect, test } from "bun:test";

import { PersistenceError } from "@workspace/db";
import { Effect, Option } from "effect";

import { ownerZone, ownerZoneText } from "./owner-zone";

test("names the owner's zone with its offset at that moment", () => {
  expect(ownerZoneText("Europe/Sofia", new Date("2026-12-10T12:00:00Z"))).toBe(
    "the owner's zone is Europe/Sofia, UTC+02:00 now"
  );
  expect(ownerZoneText("Europe/Sofia", new Date("2026-07-10T12:00:00Z"))).toBe(
    "the owner's zone is Europe/Sofia, UTC+03:00 now"
  );
  expect(ownerZoneText("UTC", new Date("2026-07-10T12:00:00Z"))).toBe(
    "the owner's zone is UTC, UTC+00:00 now"
  );
});

const zone = async (stored: Effect.Effect<Option.Option<string>, unknown>) =>
  await Effect.runPromise(ownerZone({ defaultTz: "Asia/Tokyo", stored }));

test("takes the stored zone, else the default zone", async () => {
  expect(await zone(Effect.succeed(Option.some("Europe/Sofia")))).toBe(
    "Europe/Sofia"
  );
  expect(await zone(Effect.succeed(Option.some("Not/AZone")))).toBe(
    "Asia/Tokyo"
  );
  expect(await zone(Effect.succeed(Option.none()))).toBe("Asia/Tokyo");
});

test("a failed settings read falls back to the default zone", async () => {
  const busy = new PersistenceError({
    cause: "database is locked",
    operation: "SettingsRepo.get",
    reason: "Busy",
  });
  expect(await zone(Effect.fail(busy))).toBe("Asia/Tokyo");
  expect(await zone(Effect.die("no such table: settings"))).toBe("Asia/Tokyo");
});
