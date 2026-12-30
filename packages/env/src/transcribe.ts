import { Config, Effect, Option, Redacted } from "effect";

/** Blank counts as absent, as for every other key in `.env`. */
const text = (name: string) =>
  Config.option(Config.String(name)).pipe(
    Config.map((value) =>
      value.pipe(
        Option.map((raw) => raw.trim()),
        Option.filter((raw) => raw.length > 0)
      )
    )
  );

const secret = (name: string) =>
  text(name).pipe(Config.map(Option.map((value) => Redacted.make(value))));

export const isHttpUrl = (url: string) =>
  URL.canParse(url) && ["http:", "https:"].includes(new URL(url).protocol);

/**
 * What the voice transcription engines besides Groq need. Each value is
 * optional and an engine with one missing is only shown as not ready, so
 * nothing here fails the boot but a `TRANSCRIBE_URL` that is no web address.
 *
 * The secrets' names start with `TRANSCRIBE_`: the owner's runs inherit the bot's
 * env, and a `CLOUDFLARE_API_TOKEN` in it would take over their `wrangler`.
 */
export const loadTranscribe = Effect.gen(function* loadTranscribe() {
  const baseUrl = yield* text("TRANSCRIBE_URL").pipe(
    Config.map(Option.map((url) => url.replace(/\/+$/u, "")))
  );
  if (Option.isSome(baseUrl) && !isHttpUrl(baseUrl.value)) {
    return yield* Effect.die(
      `TRANSCRIBE_URL: expected an http(s) URL, got "${baseUrl.value}"`
    );
  }
  return {
    cloudflare: {
      accountId: yield* text("TRANSCRIBE_CLOUDFLARE_ACCOUNT_ID"),
      token: yield* secret("TRANSCRIBE_CLOUDFLARE_TOKEN"),
    },
    custom: {
      apiKey: yield* secret("TRANSCRIBE_API_KEY"),
      baseUrl,
      model: yield* text("TRANSCRIBE_MODEL"),
    },
    hex: {
      bin: Option.getOrElse(yield* text("HEX_BIN"), () => "hex"),
      model: Option.getOrElse(yield* text("HEX_MODEL"), () => "parakeet_v3"),
    },
  } as const;
});

export type TranscribeConfig = Effect.Success<typeof loadTranscribe>;
