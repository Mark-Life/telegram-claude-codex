import { describe, expect, test } from "bun:test";

import { ConfigProvider, Effect, Option, Redacted } from "effect";

import { AppConfig } from "./bot";

/** The bot's config as read from exactly these variables. */
const loadFrom = async (env: Record<string, string>) =>
  await Effect.runPromise(
    Effect.gen(function* read() {
      return yield* AppConfig;
    }).pipe(
      Effect.provide(AppConfig.layer),
      Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord(env)))
    )
  );

const REQUIRED = { ALLOWED_USER_ID: "123456789", BOT_TOKEN: "123:abc" };

describe("GROQ_API_KEY", () => {
  test("the config loads without it, with no key", async () => {
    const config = await loadFrom(REQUIRED);
    expect(Option.isNone(config.groqApiKey)).toBe(true);
  });

  test("a blank key reads as no key", async () => {
    const config = await loadFrom({ ...REQUIRED, GROQ_API_KEY: "  " });
    expect(Option.isNone(config.groqApiKey)).toBe(true);
  });

  test("a set key is kept, redacted", async () => {
    const config = await loadFrom({ ...REQUIRED, GROQ_API_KEY: "gsk_test" });
    expect(Redacted.value(Option.getOrThrow(config.groqApiKey))).toBe(
      "gsk_test"
    );
  });
});
