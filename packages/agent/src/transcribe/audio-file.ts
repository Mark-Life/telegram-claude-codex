import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect } from "effect";

import { TranscriptionError } from "./engine";
import type { Audio, TranscriberId } from "./engine";
import { reasonOf } from "./http";

/**
 * `use` the recording as a file, for an engine that is a program. It lies
 * alone in a private directory, which goes when `use` ends, however it ends.
 */
export const withAudioFile = <A>(
  input: { readonly audio: Audio; readonly engine: TranscriberId },
  use: (file: string) => Effect.Effect<A, TranscriptionError>
): Effect.Effect<A, TranscriptionError> => {
  const failed = (cause: unknown) =>
    new TranscriptionError({ engine: input.engine, reason: reasonOf(cause) });
  return Effect.acquireUseRelease(
    Effect.tryPromise({
      catch: failed,
      try: async () => await mkdtemp(path.join(tmpdir(), "transcribe-")),
    }),
    (dir) => {
      const file = path.join(dir, path.basename(input.audio.filename));
      return Effect.tryPromise({
        catch: failed,
        try: async () => {
          await writeFile(file, input.audio.bytes);
        },
      }).pipe(Effect.andThen(use(file)));
    },
    (dir) =>
      Effect.promise(async () => {
        await rm(dir, { force: true, recursive: true });
      })
  );
};
