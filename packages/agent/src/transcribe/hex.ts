import { existsSync } from "node:fs";

import type { TranscribeConfig } from "@workspace/env/transcribe";
import { spawn } from "bun";
import { Duration, Effect, Option, Schema } from "effect";

import { withAudioFile } from "./audio-file";
import { lacking, ready, TranscriptionError } from "./engine";
import type { Engine } from "./engine";
import { reasonOf, within } from "./http";

/** Hex needs about 5 s a minute of audio on 16 cores, and sometimes hangs. */
const TIMEOUT_MINUTES = 2;
const NO_SPEECH_EXIT = 4;
/** How much of its stderr to show. */
const DETAIL_CHARS = 400;

const failed = (reason: string) =>
  new TranscriptionError({ engine: "hex", reason });

/** Where the CLI is: a path as given, or a name found on `PATH`. */
const findHex = (bin: string) => {
  if (bin.includes("/")) {
    return existsSync(bin) ? bin : undefined;
  }
  return Bun.which(bin) ?? undefined;
};

const decodeTranscript = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      status: Schema.Literal("transcript"),
      text: Schema.String,
    })
  )
);
const decodeError = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ message: Schema.String, status: Schema.Literal("error") })
  )
);

/** Read one finished `hex transcribe --json`; no speech is an empty text. */
const readHexRun = (run: {
  readonly code: number;
  readonly stderr: string;
  readonly stdout: string;
}): Effect.Effect<string, TranscriptionError> => {
  if (run.code === NO_SPEECH_EXIT) {
    return Effect.succeed("");
  }
  const transcript = decodeTranscript(run.stdout);
  if (run.code === 0 && Option.isSome(transcript)) {
    return Effect.succeed(transcript.value.text);
  }
  const detail = Option.match(decodeError(run.stdout), {
    onNone: () => run.stderr.trim().slice(-DETAIL_CHARS),
    onSome: ({ message }) => message,
  });
  return Effect.fail(
    failed(`exit ${run.code}${detail.length > 0 ? `: ${detail}` : ""}`)
  );
};

/** Transcribe one file with the CLI, killed when the time is up. */
const transcribeWithHex = (input: {
  readonly bin: string;
  readonly file: string;
  readonly model: string;
}) =>
  Effect.tryPromise({
    catch: (cause) => failed(reasonOf(cause)),
    try: async (signal) => {
      const proc = spawn({
        cmd: [
          input.bin,
          "transcribe",
          input.file,
          "--model",
          input.model,
          "--json",
        ],
        killSignal: "SIGKILL",
        signal,
        stderr: "pipe",
        stdout: "pipe",
      });
      const [code, stderr, stdout] = await Promise.all([
        proc.exited,
        new Response(proc.stderr).text(),
        new Response(proc.stdout).text(),
      ]);
      return { code, stderr, stdout };
    },
  }).pipe(
    Effect.flatMap(readHexRun),
    within("hex", Duration.minutes(TIMEOUT_MINUTES)),
    Effect.withSpan("transcribe.hex")
  );

/** The Hex app's CLI on this machine: no key, and the audio stays here. */
export const hexEngine = ({ bin, model }: TranscribeConfig["hex"]): Engine =>
  Effect.sync(() => {
    const found = findHex(bin);
    return found === undefined
      ? lacking({ kind: "noHex" })
      : ready((audio) =>
          withAudioFile({ audio, engine: "hex" }, (file) =>
            transcribeWithHex({ bin: found, file, model })
          )
        );
  });
