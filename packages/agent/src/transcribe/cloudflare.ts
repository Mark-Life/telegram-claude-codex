import type { TranscribeConfig } from "@workspace/env/transcribe";
import { Duration, Effect, Option, Redacted, Schema } from "effect";

import { lacking, ready, unsetOf } from "./engine";
import type { Engine } from "./engine";
import { postAudio } from "./http";

const API = "https://api.cloudflare.com/client/v4/accounts";
const MODEL = "@cf/openai/whisper-large-v3-turbo";
const TIMEOUT = Duration.minutes(1);

const Answer = Schema.Struct({
  result: Schema.Struct({ text: Schema.String }),
});

/** Whisper on Cloudflare Workers AI; it takes the recording as base64. */
export const cloudflareEngine = ({
  accountId,
  token,
}: TranscribeConfig["cloudflare"]): Engine =>
  Effect.succeed(
    Option.match(Option.all({ accountId, token }), {
      onNone: () =>
        lacking(
          unsetOf({
            TRANSCRIBE_CLOUDFLARE_ACCOUNT_ID: accountId,
            TRANSCRIBE_CLOUDFLARE_TOKEN: token,
          })
        ),
      onSome: (account) =>
        ready(({ bytes }) =>
          postAudio({
            answer: Answer,
            body: JSON.stringify({
              audio: bytes.toBase64(),
              vad_filter: true,
            }),
            engine: "cloudflare",
            headers: {
              Authorization: `Bearer ${Redacted.value(account.token)}`,
              "Content-Type": "application/json",
            },
            timeout: TIMEOUT,
            url: `${API}/${encodeURIComponent(account.accountId)}/ai/run/${MODEL}`,
          }).pipe(
            Effect.map(({ result }) => result.text),
            Effect.withSpan("transcribe.cloudflare")
          )
        ),
    })
  );
