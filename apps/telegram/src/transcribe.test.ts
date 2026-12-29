import { describe, expect, test } from "bun:test";

import { TranscriptionOff } from "@workspace/agent/transcribe";
import { Database, SettingsRepo } from "@workspace/db";
import { AppConfig } from "@workspace/env/bot";
import { Cause, ConfigProvider, Effect, Exit, Layer, Option } from "effect";

import { TelegramAccount } from "./telegram/telegram-account";
import { TranscribeService } from "./transcribe";

const buffer = Buffer.from("audio-bytes");

describe("TranscribeService without GROQ_API_KEY", () => {
  const layer = TranscribeService.layer.pipe(
    Layer.provide(TelegramAccount.layer),
    Layer.provide(SettingsRepo.layer),
    Layer.provide(Database.layer({ filename: ":memory:" })),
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
          enabled: yield* service.enabled,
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
