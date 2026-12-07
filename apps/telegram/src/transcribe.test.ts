import { describe, expect, test } from "bun:test";

import { AppConfig } from "@workspace/env/bot";
import {
  Cause,
  ConfigProvider,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
} from "effect";

import {
  TranscribeService,
  TranscriptionError,
  TranscriptionOff,
  transcribeWith,
} from "./transcribe";
import type { Transcriber } from "./transcribe";

/** The scripted stand-in for `audio.transcriptions.create`. */
type CreateTranscription = (
  body: Parameters<Transcriber["audio"]["transcriptions"]["create"]>[0]
) => Promise<{ text: string }>;

/** A fake Groq surface whose transcription call is scripted per test. */
const fakeClient = (create: CreateTranscription) => {
  const audio = { transcriptions: { create } };
  // SAFETY: transcribeWith only ever calls audio.transcriptions.create; the
  // rest of the Groq surface is unreachable from these tests.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the Groq client carries a surface no fake can supply
  return { audio } as Transcriber;
};

const buffer = Buffer.from("audio-bytes");

/** Message carried by a tagged failure's cause, or "" when it is not an Error. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- a failure cause is unknown by construction
const messageOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : "";

/** Extract the tagged failure from an Exit, or null if it succeeded/defected. */
const failureOf = (exit: Exit.Exit<string, TranscriptionError>) =>
  Exit.isFailure(exit)
    ? Option.getOrNull(Cause.findErrorOption(exit.cause))
    : null;

describe("transcribeWith", () => {
  test("returns the transcript text on success", async () => {
    const client = fakeClient(
      async () => await Promise.resolve({ text: "hello world" })
    );
    const text = await Effect.runPromise(
      transcribeWith(client, buffer, "voice.ogg")
    );
    expect(text).toBe("hello world");
  });

  test("wraps a client rejection in a tagged TranscriptionError", async () => {
    const client = fakeClient(async () => {
      await Promise.reject(new Error("429 rate limit"));
      return { text: "" };
    });
    const failure = failureOf(
      await Effect.runPromiseExit(transcribeWith(client, buffer, "voice.ogg"))
    );
    expect(failure).toBeInstanceOf(TranscriptionError);
    expect(messageOf(failure?.cause)).toContain("429 rate limit");
  });

  test("a stalled request times out as a TranscriptionError", async () => {
    // never resolves — simulates a stalled request
    const client = fakeClient(async () => {
      await Bun.sleep(60_000);
      return { text: "" };
    });
    const failure = failureOf(
      await Effect.runPromiseExit(
        transcribeWith(client, buffer, "voice.ogg", Duration.millis(20))
      )
    );
    expect(failure).toBeInstanceOf(TranscriptionError);
    expect(messageOf(failure?.cause)).toContain("timed out");
  });
});

describe("TranscribeService without GROQ_API_KEY", () => {
  const layer = TranscribeService.layer.pipe(
    Layer.provide(AppConfig.layer),
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.fromEnvRecord({
          ALLOWED_USER_ID: "123456789",
          BOT_TOKEN: "123:abc",
        })
      )
    )
  );

  test("is off, and a call fails as TranscriptionOff", async () => {
    const { enabled, exit } = await Effect.runPromise(
      Effect.gen(function* run() {
        const service = yield* TranscribeService;
        return {
          enabled: service.enabled,
          exit: yield* Effect.exit(service.transcribe(buffer, "voice.ogg")),
        };
      }).pipe(Effect.provide(layer))
    );
    expect(enabled).toBe(false);
    expect(
      Exit.isFailure(exit)
        ? Option.getOrNull(Cause.findErrorOption(exit.cause))
        : null
    ).toBeInstanceOf(TranscriptionOff);
  });
});
