#!/usr/bin/env bun
// Transcribe the sound of an audio or video file, for a run that has to know
// what a clip says without being able to listen to it. The engine is the one
// the owner picked in /settings (`transcriber`); when it cannot run or fails,
// Groq takes over if it has a key, and stderr says why.
//
//   bun transcribe-audio.ts --path <absolute file path>
//
// stdout is the transcript alone. A file with no audio track prints nothing
// and exits 0; stderr says so. With no engine ready it exits 1 and says so.
// ffmpeg first cuts the track down to mono 16 kHz 32 kbit/s MP3, which keeps
// about 100 minutes under Groq's 25 MB upload limit.

import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { BunRuntime } from "@effect/platform-bun";
import { SettingsRepo } from "@workspace/db";
import { AppConfig } from "@workspace/env/bot";
import { spawn } from "bun";
import { Console, Duration, Effect, Option, Schema } from "effect";

import {
  canTranscribe,
  cloudflareEngine,
  codexEngine,
  customEngine,
  groqEngine,
  hexEngine,
  parseTranscriber,
  ready,
  transcribeOn,
  TranscriptionError,
} from "../src/transcribe";
import type { Engine, Engines } from "../src/transcribe";
import { DbCliLive, quietLogger } from "./lib/db-cli";

/** How much of a failing tool's stderr to show. */
const DETAIL_CHARS = 400;
/** A long clip takes Groq longer than a voice note does. */
const GROQ_TIMEOUT_MINUTES = 3;
/** Room for ffmpeg, the picked engine and Groq after it. */
const TIMEOUT = "7 minutes";

/** The command refused its input or a step failed; the message goes to stderr. */
// oxlint-disable-next-line unicorn/throw-new-error -- a class factory, not a throw
class TranscribeFailure extends Schema.TaggedError<TranscribeFailure>()(
  "TranscribeFailure",
  { message: Schema.String }
) {}

const fail = (message: string) => new TranscribeFailure({ message });

/** Read a `--flag value` pair from argv; undefined when absent. */
const readFlag = (flag: string) => {
  const idx = process.argv.indexOf(flag);
  return idx === -1 ? undefined : process.argv[idx + 1];
};

/** Run a binary to completion; its stdout on exit 0, a failure otherwise. */
const run = (cmd: string[]) =>
  Effect.tryPromise({
    catch: () => fail(`${cmd[0]} could not be started; is it installed?`),
    try: async () => {
      const proc = spawn({ cmd, stderr: "pipe", stdout: "pipe" });
      const [code, out, err] = await Promise.all([
        proc.exited,
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
      ]);
      return { code, err, out };
    },
  }).pipe(
    Effect.flatMap(({ code, err, out }) =>
      code === 0
        ? Effect.succeed(out)
        : Effect.fail(
            fail(`${cmd[0]} exited ${code}: ${err.trim().slice(-DETAIL_CHARS)}`)
          )
    )
  );

const hasAudio = (file: string) =>
  run([
    "ffprobe",
    "-v",
    "error",
    "-select_streams",
    "a",
    "-show_entries",
    "stream=index",
    "-of",
    "csv=p=0",
    file,
  ]).pipe(Effect.map((out) => out.trim().length > 0));

/** The audio track as a small MP3 in a temp file, removed when the scope ends. */
const extractAudio = (file: string) =>
  Effect.acquireRelease(
    Effect.sync(() =>
      path.join(tmpdir(), `transcribe-${process.pid}-${Date.now()}.mp3`)
    ).pipe(
      Effect.tap((out) =>
        run([
          "ffmpeg",
          "-v",
          "error",
          "-y",
          "-i",
          file,
          "-vn",
          "-ac",
          "1",
          "-ar",
          "16000",
          "-b:a",
          "32k",
          out,
        ])
      )
    ),
    (out) =>
      Effect.promise(async () => {
        await rm(out, { force: true });
      })
  );

/** The engine picked in /settings; an unreadable table is Groq. */
const pickedEngine = Effect.flatMap(SettingsRepo, (settings) =>
  settings.get("transcriber")
).pipe(
  Effect.map((raw) => parseTranscriber(Option.getOrUndefined(raw))),
  Effect.provide(DbCliLive),
  Effect.catchCause((cause) =>
    Effect.as(
      Effect.logWarning("transcriber setting read failed, using Groq", cause),
      "groq" as const
    )
  )
);

/**
 * The account's session file belongs to the bot process, and a second client
 * on it would fight the bot over it.
 */
const botOnly: Engine = Effect.succeed(
  ready(
    () =>
      new TranscriptionError({
        engine: "telegram",
        reason: "it runs only inside the bot process",
      })
  )
);

const main = Effect.gen(function* main() {
  const file = readFlag("--path");
  if (file === undefined || !path.isAbsolute(file)) {
    return yield* fail(
      "usage: bun transcribe-audio.ts --path <absolute audio or video path>"
    );
  }
  const cfg = yield* AppConfig;
  const engines: Engines = {
    cloudflare: cloudflareEngine(cfg.transcribe.cloudflare),
    codex: codexEngine,
    custom: customEngine(cfg.transcribe.custom),
    groq: groqEngine(cfg.groqApiKey, Duration.minutes(GROQ_TIMEOUT_MINUTES)),
    hex: hexEngine(cfg.transcribe.hex),
    telegram: botOnly,
  };
  const picked = yield* pickedEngine;
  if (!(yield* canTranscribe(engines, picked))) {
    return yield* fail(
      "voice transcription is off: set GROQ_API_KEY in the bot's .env (a key from console.groq.com), or set up another engine and pick it in /settings"
    );
  }
  const exists = yield* Effect.promise(
    async () => await Bun.file(file).exists()
  );
  if (!exists) {
    return yield* fail(`no such file: ${file}`);
  }
  if (!(yield* hasAudio(file))) {
    return yield* Console.error("no audio track");
  }
  const audio = yield* extractAudio(file);
  const bytes = yield* Effect.promise(
    async () => await Bun.file(audio).bytes()
  );
  const text = yield* transcribeOn({
    audio: { bytes, filename: path.basename(audio) },
    engines,
    picked,
  });
  return yield* Console.log(text.trim());
}).pipe(
  Effect.scoped,
  Effect.timeoutOrElse({
    duration: TIMEOUT,
    orElse: () => Effect.fail(fail(`timed out after ${TIMEOUT}`)),
  }),
  Effect.catchTag(
    ["TranscribeFailure", "TranscriptionError", "TranscriptionOff"],
    (failure) =>
      Console.error(failure.message).pipe(
        Effect.andThen(Effect.sync(() => process.exit(1)))
      )
  ),
  Effect.provide(AppConfig.layer),
  Effect.provide(quietLogger)
);

BunRuntime.runMain(main);
