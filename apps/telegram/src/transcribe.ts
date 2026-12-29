import {
  canTranscribe,
  cloudflareEngine,
  codexEngine,
  customEngine,
  groqEngine,
  hexEngine,
  parseTranscriber,
  sharesRecording,
  transcribeOn,
} from "@workspace/agent/transcribe";
import type { Engines, EngineState } from "@workspace/agent/transcribe";
import { SettingsRepo } from "@workspace/db";
import { AppConfig } from "@workspace/env/bot";
import { Context, Effect, Layer, Option, Record as Rec } from "effect";

import { TelegramAccount } from "./telegram/telegram-account";
import { telegramEngine } from "./telegram/telegram-voice";

const gapOf = (state: EngineState) => (state.ready ? undefined : state.gap);

const make = Effect.gen(function* make() {
  const cfg = yield* AppConfig;
  const settings = yield* SettingsRepo;
  const engines: Engines = {
    cloudflare: cloudflareEngine(cfg.transcribe.cloudflare),
    codex: codexEngine,
    custom: customEngine(cfg.transcribe.custom),
    groq: groqEngine(cfg.groqApiKey),
    hex: hexEngine(cfg.transcribe.hex),
    telegram: telegramEngine(yield* TelegramAccount),
  };

  /** The engine picked in `/settings`; a failed read is Groq, the default. */
  const picked = settings.get("transcriber").pipe(
    Effect.map((raw) => parseTranscriber(Option.getOrUndefined(raw))),
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning("transcriber setting read failed, using Groq", error),
        "groq" as const
      )
    )
  );

  return {
    /** Whether a voice note would be transcribed now. */
    enabled: Effect.flatMap(picked, (engine) => canTranscribe(engines, engine)),
    /** What each engine lacks now; undefined for one that is ready. */
    gaps: Effect.map(Effect.all(engines), (states) => Rec.map(states, gapOf)),
    /** `sharesRecording` of the picked engine; a failed read shares nothing. */
    sharesRecording: settings.get("transcriber").pipe(
      Effect.map((raw) =>
        sharesRecording(parseTranscriber(Option.getOrUndefined(raw)))
      ),
      Effect.orElseSucceed(() => false)
    ),
    transcribe: (buffer: Buffer, filename: string) =>
      Effect.flatMap(picked, (engine) =>
        transcribeOn({
          audio: { bytes: new Uint8Array(buffer), filename },
          engines,
          picked: engine,
        })
      ),
  } as const;
});

/**
 * TranscribeService: voice to text on the engine the `transcriber` setting
 * names, read on every call, so a change in `/settings` needs no restart.
 * Fails with `TranscriptionError`, or with `TranscriptionOff` when neither
 * that engine nor Groq is ready.
 */
export class TranscribeService extends Context.Service<
  TranscribeService,
  Effect.Success<typeof make>
>()("@workspace/TranscribeService") {
  static readonly layer = Layer.effect(TranscribeService, make);
}
