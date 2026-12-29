import type { TelegramClient, tl } from "@mtcute/bun";
import {
  lacking,
  ready,
  TranscriptionError,
} from "@workspace/agent/transcribe";
import type { Audio, Engine } from "@workspace/agent/transcribe";
import { Effect, Match } from "effect";

import type {
  TelegramAccountError,
  TelegramAccountHandle,
} from "./telegram-account";

/** What `messages.transcribeAudioFile` takes. */
const MAX_BYTES = 1_048_576;
const TIMEOUT_MS = 60_000;

const updatesIn = (update: tl.TypeUpdates): readonly tl.TypeUpdate[] => {
  if (update._ === "updates" || update._ === "updatesCombined") {
    return update.updates;
  }
  return update._ === "updateShort" ? [update.update] : [];
};

/**
 * Upload the recording and wait for its transcript. The first answer is
 * usually pending, and the text comes as an update, maybe before the answer
 * itself, so every finished one is kept from the start. Asking again would
 * return it too, but soon earns a flood wait.
 */
export const transcribeOnProbe = async (
  probe: Pick<TelegramClient, "call" | "onServerUpdate" | "uploadFile">,
  { bytes, filename }: Audio
) => {
  const finished = new Map<string, string>();
  const waiting = new Map<string, (text: string) => void>();
  probe.onServerUpdate.add((batch) => {
    for (const update of updatesIn(batch)) {
      if (
        update._ === "updateTranscribedAudioFile" &&
        update.pending !== true
      ) {
        const id = update.transcriptionId.toString();
        finished.set(id, update.text);
        waiting.get(id)?.(update.text);
      }
    }
  });
  // Telegram sends updates to a connection only once it has asked for state.
  await probe.call({ _: "updates.getState" });
  const { inputFile } = await probe.uploadFile({
    file: bytes,
    fileMime: "audio/ogg",
    fileName: filename,
  });
  const answer = await probe.call({
    _: "messages.transcribeAudioFile",
    file: inputFile,
  });
  if (answer.pending !== true) {
    return answer.text;
  }
  const id = answer.transcriptionId.toString();
  const text = Promise.withResolvers<string>();
  waiting.set(id, text.resolve);
  return finished.get(id) ?? (await text.promise);
};

const failed = (reason: string) =>
  new TranscriptionError({ engine: "telegram", reason });

const reasonOf = (error: TelegramAccountError) => {
  if (error.reason === "flood") {
    return `Telegram asks to wait ${error.retryAfter ?? "a few"} seconds`;
  }
  const cause =
    error.cause instanceof Error ? error.cause.message : String(error.cause);
  return error.rpc ?? cause;
};

/**
 * Telegram's own transcription on the owner's logged-in Premium account. A
 * client without Premium is asked about again on each read, so buying it
 * needs no restart.
 */
export const telegramEngine = (account: TelegramAccountHandle): Engine => {
  const run = ready((audio) =>
    audio.bytes.length > MAX_BYTES
      ? failed("the audio is over 1 MB, the most Telegram takes")
      : account
          .probe({
            fn: async (probe) => await transcribeOnProbe(probe, audio),
            method: "transcribeAudioFile",
            timeoutMs: TIMEOUT_MS,
          })
          .pipe(
            Effect.mapError((error) => failed(reasonOf(error))),
            Effect.withSpan("transcribe.telegram")
          )
  );
  const premiumNow = account
    .use("getMe", async (client) => await client.getMe())
    .pipe(
      Effect.map((me) => me.isPremium),
      Effect.orElseSucceed(() => false)
    );
  return Effect.flatMap(account.status, (status) =>
    Match.value(status).pipe(
      Match.tag("off", () => Effect.succeed(lacking({ kind: "accountOff" }))),
      Match.tag("logged-out", () =>
        Effect.succeed(lacking({ kind: "loggedOut" }))
      ),
      Match.tag("logged-in", ({ self }) =>
        self.premium === false
          ? Effect.map(premiumNow, (premium) =>
              premium ? run : lacking({ kind: "noPremium" })
            )
          : Effect.succeed(run)
      ),
      Match.exhaustive
    )
  );
};
