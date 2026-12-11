import { expect, test } from "bun:test";

import { ownerZoneText } from "./owner-zone";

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
