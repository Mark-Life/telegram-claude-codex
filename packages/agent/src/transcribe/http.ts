import { Duration, Effect, Schema } from "effect";

import { TranscriptionError } from "./engine";
import type { Audio, TranscriberId } from "./engine";

/** How much of a server's error body to show. */
const DETAIL_CHARS = 400;

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- a thrown value is unknown by construction
export const reasonOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause);

/** The recording as a form upload; servers tell the format by name and type. */
export const audioFile = ({ bytes, filename }: Audio) =>
  new File([bytes], filename, {
    type: filename.endsWith(".mp3") ? "audio/mpeg" : "audio/ogg",
  });

/** Fail with `engine`'s own error once `duration` has passed. */
export const within =
  (engine: TranscriberId, duration: Duration.Duration) =>
  <A>(
    effect: Effect.Effect<A, TranscriptionError>
  ): Effect.Effect<A, TranscriptionError> =>
    Effect.timeoutOrElse(effect, {
      duration,
      orElse: () =>
        Effect.fail(
          new TranscriptionError({
            engine,
            reason: `timed out after ${Duration.toSeconds(duration)}s`,
          })
        ),
    });

/** POST a recording and read the JSON answer; every way to fail is a line. */
export const postAudio = <S extends Schema.ConstraintDecoder<unknown>>(input: {
  readonly answer: S;
  readonly body: BodyInit;
  readonly engine: TranscriberId;
  readonly headers: Record<string, string>;
  readonly timeout: Duration.Duration;
  readonly url: string;
}): Effect.Effect<S["Type"], TranscriptionError> => {
  const failed = (reason: string) =>
    new TranscriptionError({ engine: input.engine, reason });
  return Effect.tryPromise({
    catch: (cause) => failed(reasonOf(cause)),
    try: async (signal) => {
      const response = await fetch(input.url, {
        body: input.body,
        headers: input.headers,
        method: "POST",
        signal,
      });
      return { body: await response.text(), response };
    },
  }).pipe(
    Effect.flatMap(({ body, response }) =>
      response.ok
        ? Schema.decodeUnknownEffect(Schema.fromJsonString(input.answer))(
            body
          ).pipe(Effect.mapError(() => failed("answered without a transcript")))
        : failed(
            `answered ${response.status}: ${body.trim().slice(0, DETAIL_CHARS)}`
          )
    ),
    within(input.engine, input.timeout)
  );
};
