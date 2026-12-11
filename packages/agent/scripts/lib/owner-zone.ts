import { isValidTimeZone } from "@workspace/db";
import { parseDefaultTz } from "@workspace/env/bot";
import { Effect, Option, Result } from "effect";

/**
 * The owner's zone: `/settings` first, else the bot's `DEFAULT_TZ` (passed as
 * `--default-tz`, since an agent CLI starts the server with its own env).
 * A failed settings read falls back too: the zone is a hint in a tool text,
 * and losing it must not cost the run its tools.
 */
export const ownerZone = <E, R>(input: {
  defaultTz: string | undefined;
  stored: Effect.Effect<Option.Option<string>, E, R>;
}) => {
  const fallback = () => {
    const parsed = parseDefaultTz(input.defaultTz);
    return Result.isSuccess(parsed) ? parsed.success : "UTC";
  };
  return input.stored.pipe(
    Effect.map((stored) =>
      Option.getOrElse(Option.filter(stored, isValidTimeZone), fallback)
    ),
    Effect.catchCause((cause) =>
      Effect.logWarning("owner zone read failed", cause).pipe(
        Effect.as(fallback())
      )
    )
  );
};

/** The zone's offset from UTC at `now`, as `UTC+02:00`. */
const offsetAt = (zone: string, now: Date) => {
  const name =
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "longOffset",
    })
      .formatToParts(now)
      .find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  return name === "GMT" ? "UTC+00:00" : name.replace("GMT", "UTC");
};

/** How the query tool names the owner's zone, so "today" is their day. */
export const ownerZoneText = (zone: string, now: Date) =>
  `the owner's zone is ${zone}, ${offsetAt(zone, now)} now`;
