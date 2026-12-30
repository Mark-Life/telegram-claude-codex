import { spawn } from "bun";
import { Effect } from "effect";

import { refuse } from "./db-cli";

/** How much of a failing tool's stderr to show. */
const DETAIL_CHARS = 400;

/** Run a binary to completion: its stdout on exit 0, a refusal otherwise. */
export const run = (cmd: readonly string[]) =>
  Effect.tryPromise({
    catch: () => refuse(`${cmd[0]} could not be started; is it installed?`),
    try: async () => {
      const proc = spawn({ cmd: [...cmd], stderr: "pipe", stdout: "pipe" });
      const [code, out, err] = await Promise.all([
        proc.exited,
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
      ]);
      return { code, err, out };
    },
  }).pipe(
    Effect.flatMap(({ code, err, out }) =>
      code === 0
        ? Effect.succeed(out)
        : refuse(`${cmd[0]} exited ${code}: ${err.trim().slice(-DETAIL_CHARS)}`)
    )
  );
