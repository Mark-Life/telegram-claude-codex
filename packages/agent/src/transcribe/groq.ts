import { Duration, Effect, Option, Redacted } from "effect";
import { Groq } from "groq-sdk";

import { lacking, ready, TranscriptionError, unsetOf } from "./engine";
import type { Audio, Engine } from "./engine";
import { audioFile, reasonOf, within } from "./http";

const TIMEOUT_SECONDS = 60;
const MODEL = "whisper-large-v3-turbo";
const BYTES_PER_MB = 1_048_576;
const MAX_MB = 25;

/** The Groq surface this engine calls: lets tests inject a fake. */
export type Transcriber = Pick<Groq, "audio">;

/**
 * One timeout-bounded Groq Whisper transcription. Pure over the client, so a
 * fake can drive it in tests with no network.
 */
export const transcribeWithGroq = (
  client: Transcriber,
  audio: Audio,
  timeout: Duration.Duration = Duration.seconds(TIMEOUT_SECONDS)
) => {
  const megabytes = Math.ceil(audio.bytes.length / BYTES_PER_MB);
  if (megabytes > MAX_MB) {
    return new TranscriptionError({
      engine: "groq",
      reason: `the audio is ${megabytes} MB, ${MAX_MB} MB is the most it takes`,
    });
  }
  return Effect.tryPromise({
    catch: (cause) =>
      new TranscriptionError({ engine: "groq", reason: reasonOf(cause) }),
    try: async () =>
      await client.audio.transcriptions.create({
        file: audioFile(audio),
        model: MODEL,
      }),
  }).pipe(
    within("groq", timeout),
    Effect.map((response) => response.text),
    Effect.withSpan("transcribe.groq")
  );
};

/** Groq Whisper: the default engine, and the fallback of every other one. */
export const groqEngine = (
  apiKey: Option.Option<Redacted.Redacted>,
  timeout?: Duration.Duration
): Engine =>
  Effect.succeed(
    Option.match(apiKey, {
      onNone: () => lacking(unsetOf({ GROQ_API_KEY: apiKey })),
      onSome: (key) => {
        const client = new Groq({ apiKey: Redacted.value(key) });
        return ready((audio) => transcribeWithGroq(client, audio, timeout));
      },
    })
  );
