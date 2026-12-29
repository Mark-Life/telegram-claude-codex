import type { TranscribeConfig } from "@workspace/env/transcribe";
import { Duration, Effect, Option, Redacted, Schema } from "effect";

import { lacking, ready, unsetOf } from "./engine";
import type { Engine } from "./engine";
import { audioFile, postAudio } from "./http";

/** A local server on a busy CPU may need longer than the audio lasts. */
const TIMEOUT_MINUTES = 3;

const Answer = Schema.Struct({ text: Schema.String });

/**
 * Any server with OpenAI's `POST /audio/transcriptions`: a hosted one, or
 * one on this machine that several bots share. A local one needs no key.
 */
export const customEngine = ({
  apiKey,
  baseUrl,
  model,
}: TranscribeConfig["custom"]): Engine =>
  Effect.succeed(
    Option.match(Option.all({ baseUrl, model }), {
      onNone: () =>
        lacking(unsetOf({ TRANSCRIBE_MODEL: model, TRANSCRIBE_URL: baseUrl })),
      onSome: (server) =>
        ready((audio) => {
          const body = new FormData();
          body.append("file", audioFile(audio));
          body.append("model", server.model);
          return postAudio({
            answer: Answer,
            body,
            engine: "custom",
            headers: Option.match(apiKey, {
              onNone: () => ({}),
              onSome: (key) => ({
                Authorization: `Bearer ${Redacted.value(key)}`,
              }),
            }),
            timeout: Duration.minutes(TIMEOUT_MINUTES),
            url: `${server.baseUrl}/audio/transcriptions`,
          }).pipe(
            Effect.map(({ text }) => text),
            Effect.withSpan("transcribe.custom")
          );
        }),
    })
  );
