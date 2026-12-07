import { AppConfig } from "@workspace/env/bot";
import {
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
} from "effect";
import { Groq } from "groq-sdk";

const TRANSCRIBE_TIMEOUT_SECONDS = 60;
const TRANSCRIBE_TIMEOUT = Duration.seconds(TRANSCRIBE_TIMEOUT_SECONDS);
const MODEL = "whisper-large-v3-turbo";

/** Tagged failure for a Groq Whisper transcription (network, decode, or timeout). */
export class TranscriptionError extends Data.TaggedError("TranscriptionError")<{
  readonly cause: unknown;
}> {}

/** No `GROQ_API_KEY`: voice is not transcribed, and nothing was sent. */
export class TranscriptionOff extends Data.TaggedError("TranscriptionOff") {
  override readonly message =
    "Voice transcription is off: GROQ_API_KEY is not set";
}

/** The Groq surface this service actually calls — lets tests inject a fake. */
export type Transcriber = Pick<Groq, "audio">;

/**
 * One timeout-bounded Groq Whisper transcription, errors tagged. Pure over the
 * client so a fake transcriber can drive it in tests with no network.
 *
 * Telegram caps bot file downloads at 20MB, so buffers always fit within Groq's
 * request limit in a single call.
 */
export const transcribeWith = (
  client: Transcriber,
  buffer: Buffer,
  filename: string,
  timeout: Duration.Duration = TRANSCRIBE_TIMEOUT
) =>
  Effect.tryPromise({
    catch: (cause) => new TranscriptionError({ cause }),
    try: async () =>
      await client.audio.transcriptions.create({
        file: new File([new Uint8Array(buffer)], filename, {
          type: "audio/ogg",
        }),
        model: MODEL,
      }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () =>
        Effect.fail(
          new TranscriptionError({
            cause: new Error(
              `Groq transcription timed out after ${Duration.toSeconds(timeout)}s`
            ),
          })
        ),
    }),
    Effect.map((response) => response.text),
    Effect.withSpan("transcribe.audio")
  );

const make = Effect.gen(function* make() {
  const cfg = yield* AppConfig;
  // Construct with the key from AppConfig (not ambient env) so the client is
  // decoupled from process.env and built lazily in the layer scope. No key,
  // no client: every call fails with TranscriptionOff.
  const client = Option.map(
    cfg.groqApiKey,
    (key) => new Groq({ apiKey: Redacted.value(key) })
  );

  const transcribe = (buffer: Buffer, filename: string) =>
    Effect.gen(function* transcribeOrOff() {
      if (Option.isNone(client)) {
        return yield* new TranscriptionOff();
      }
      return yield* transcribeWith(client.value, buffer, filename);
    });

  return { enabled: Option.isSome(client), transcribe } as const;
});

/**
 * TranscribeService: Groq Whisper wrapped as a first-class Effect resource —
 * key from AppConfig, tagged TranscriptionError, tracing span, and an injectable
 * seam (transcribeWith) for tests. `enabled` is false without a key, and then
 * `transcribe` fails with TranscriptionOff.
 */
export class TranscribeService extends Context.Service<
  TranscribeService,
  Effect.Success<typeof make>
>()("@workspace/TranscribeService") {
  static readonly layer = Layer.effect(TranscribeService, make);
}
