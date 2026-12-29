import { Effect } from "effect";

import {
  describeGap,
  TRANSCRIBER_NAMES,
  TranscriptionError,
  TranscriptionOff,
} from "./engine";
import type { Audio, Engines, EngineState, TranscriberId } from "./engine";

/** Silence comes back as no text; the fallback may still hear something. */
const spoken = (engine: TranscriberId) => (text: string) =>
  text.trim().length === 0
    ? new TranscriptionError({ engine, reason: "heard no speech" })
    : Effect.succeed(text.trim());

/** The picked engine's transcript, or why there is none. */
const attempt = (engine: TranscriberId, state: EngineState, audio: Audio) =>
  state.ready
    ? Effect.flatMap(state.transcribe(audio), spoken(engine))
    : new TranscriptionError({ engine, reason: describeGap(state.gap) });

/**
 * Transcribe on the engine the owner picked. When it is not ready or fails,
 * one warning says why and Groq takes over, if it has a key.
 */
export const transcribeOn = Effect.fn("transcribe.audio")(function* (input: {
  readonly audio: Audio;
  readonly engines: Engines;
  readonly picked: TranscriberId;
}) {
  const { audio, engines, picked } = input;
  const groq = yield* engines.groq;
  if (picked === "groq") {
    return groq.ready
      ? yield* attempt(picked, groq, audio)
      : yield* new TranscriptionOff({ reason: describeGap(groq.gap) });
  }
  const state = yield* engines[picked];
  if (groq.ready) {
    return yield* attempt(picked, state, audio).pipe(
      Effect.catchTag("TranscriptionError", (error) =>
        Effect.logWarning(`${error.message}; using Groq instead`).pipe(
          Effect.andThen(attempt("groq", groq, audio))
        )
      )
    );
  }
  if (!state.ready) {
    return yield* new TranscriptionOff({
      reason: `${TRANSCRIBER_NAMES[picked]} is not ready (${describeGap(state.gap)}), and there is no Groq key to fall back to (${describeGap(groq.gap)})`,
    });
  }
  return yield* attempt(picked, state, audio);
});

/** Whether voice is on: the picked engine is ready, or Groq behind it. */
export const canTranscribe = (engines: Engines, picked: TranscriberId) =>
  Effect.map(Effect.all([engines[picked], engines.groq]), (states) =>
    states.some(({ ready }) => ready)
  );
