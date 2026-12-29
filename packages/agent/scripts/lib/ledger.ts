import { appendFile, mkdir } from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";

import { DATA_DIR } from "@workspace/env/paths";
import { Effect } from "effect";

/**
 * Append a CLI's change to the shared wide-event ledger, in the shape the bot
 * writes from `observability.ts`, so a change made through an agent is
 * auditable too. Best-effort: the change is already made.
 */
export const appendLedger = (
  event: string,
  fields: Readonly<Record<string, number | string | null>>
) => {
  const file = path.resolve(
    DATA_DIR,
    process.env.TG_LOG_FILE ?? "events.jsonl"
  );
  const line = `${JSON.stringify({
    ...fields,
    actor: "cli",
    event,
    host: hostname(),
    ts: new Date().toISOString(),
    version: "cli",
  })}\n`;
  return Effect.tryPromise(async () => {
    await mkdir(path.dirname(file), { recursive: true });
    await appendFile(file, line);
  }).pipe(Effect.ignore);
};
