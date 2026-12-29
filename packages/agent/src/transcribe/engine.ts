import { Data, Option } from "effect";
import type { Effect } from "effect";

/** The engines that turn a voice note into text, in menu order. */
export const TRANSCRIBERS = [
  "groq",
  "custom",
  "cloudflare",
  "telegram",
  "codex",
  "hex",
] as const;

export type TranscriberId = (typeof TRANSCRIBERS)[number];

/** The stored `transcriber` setting; unset or anything unknown is Groq. */
export const parseTranscriber = (raw: string | undefined): TranscriberId =>
  TRANSCRIBERS.find((id) => id === raw) ?? "groq";

/**
 * Whether a run's model may get the recording too. Not with Hex: who picks
 * it keeps the audio on the machine. A server of the owner's own may be in a
 * cloud, so it promises nothing.
 */
export const sharesRecording = (picked: TranscriberId) => picked !== "hex";

/** The engines as logs and errors name them. */
export const TRANSCRIBER_NAMES = {
  cloudflare: "Cloudflare",
  codex: "Codex",
  custom: "The custom transcription server",
  groq: "Groq",
  hex: "Hex",
  telegram: "Telegram",
} as const satisfies Record<TranscriberId, string>;

/** One recording. The file name's extension says what format it is. */
export interface Audio {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly filename: string;
}

/** What an engine lacks besides variables, in English. */
const GAPS = {
  accountOff:
    "the owner's Telegram account is not set up (TELEGRAM_API_ID, TELEGRAM_API_HASH)",
  loggedOut: "the owner's Telegram account is not logged in (/login)",
  noAudioModel:
    "Codex's model list for this ChatGPT account has no gpt-6.3-astra with audio input",
  noHex: "the hex command is not on this machine (HEX_BIN)",
  noPremium: "the owner's Telegram account has no Premium",
} as const;

/** What an engine lacks to run. */
export type EngineGap =
  | { readonly kind: "env"; readonly names: readonly string[] }
  | { readonly kind: keyof typeof GAPS };

/** An engine as it is now: the call to make, or what it lacks. */
export type EngineState =
  | { readonly ready: true; readonly transcribe: Transcribe }
  | { readonly gap: EngineGap; readonly ready: false };

export type Transcribe = (
  audio: Audio
) => Effect.Effect<string, TranscriptionError>;

/**
 * One way to turn a recording into text. Its state is read on every voice
 * note and every draw of the menu, so reading it must be cheap.
 */
export type Engine = Effect.Effect<EngineState>;

export type Engines = Readonly<Record<TranscriberId, Engine>>;

/** A gap in English, for logs, errors and the HTTP API. */
export const describeGap = (gap: EngineGap) =>
  gap.kind === "env" ? `${gap.names.join(", ")} not set` : GAPS[gap.kind];

/** An engine gave no transcript; `reason` says why, in a line. */
export class TranscriptionError extends Data.TaggedError("TranscriptionError")<{
  readonly engine: TranscriberId;
  readonly reason: string;
}> {
  override get message() {
    return `${TRANSCRIBER_NAMES[this.engine]} failed: ${this.reason}`;
  }
}

/** No engine that would be used is ready: nothing was sent anywhere. */
export class TranscriptionOff extends Data.TaggedError("TranscriptionOff")<{
  readonly reason: string;
}> {
  override get message() {
    return `Voice transcription is off: ${this.reason}`;
  }
}

export const ready = (transcribe: Transcribe): EngineState => ({
  ready: true,
  transcribe,
});

export const lacking = (gap: EngineGap): EngineState => ({
  gap,
  ready: false,
});

/** The variables among `values` that are not set, as a gap. */
export const unsetOf = (
  values: Readonly<Record<string, Option.Option<unknown>>>
): EngineGap => ({
  kind: "env",
  names: Object.entries(values).flatMap(([name, value]) =>
    Option.isNone(value) ? [name] : []
  ),
});
