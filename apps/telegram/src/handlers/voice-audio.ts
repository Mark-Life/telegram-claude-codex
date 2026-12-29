import { getProvider } from "@workspace/agent/registry";
import type { RunAudio } from "@workspace/agent/types";
import { Effect } from "effect";
import type { Voice } from "grammy/types";

import { accessOf } from "../access/context";
import type { BotContext } from "../access/context";
import { runAccessFor } from "../access/run-access";
import { runDirOf } from "../runs/start-run";
import { runtime } from "../runtime";
import { TranscribeService } from "../transcribe";
import { settledModelFor } from "./model-route";
import { routeProvider } from "./route-provider";
import { routeView } from "./session-routing";
import { getState } from "./user-state";

/**
 * The recording of a voice note, for a run whose model takes audio: it hears
 * the tone and the laughs a transcript loses. It travels beside the
 * transcript, which the chat, the router and every other model still read.
 */

/**
 * The longest recording a run hears; above it, the transcript alone. A
 * second costs the model about 10 tokens, and Codex keeps some 23 minutes of
 * recordings per conversation, so the last notes always fit.
 */
const MAX_HEARD_SECONDS = 600;

const OGG = "audio/ogg";

/**
 * Whether a recording may go to a run: short enough, and never while Hex is
 * the picked engine, whichever engine made the transcript. Asked once, before
 * the note is transcribed.
 */
export const mayShare = async ({ duration, mime_type: type = OGG }: Voice) =>
  duration <= MAX_HEARD_SECONDS &&
  type === OGG &&
  (await runtime.runPromise(
    Effect.flatMap(TranscribeService, (service) => service.sharesRecording)
  ));

/** The recording as a run carries it. */
export const recordingOf = (input: {
  buffer: Buffer;
  transcribed: boolean;
}): RunAudio => ({
  data: input.buffer.toString("base64"),
  mimeType: OGG,
  transcribed: input.transcribed,
});

/**
 * Whether the run a shared recording starts will hear it, so it can go on with
 * no transcript. Never in a group, where the words decide whether the bot
 * answers, nor while the router still has to pick the model from them.
 */
export const willHear = async (ctx: BotContext) => {
  const access = accessOf(ctx);
  const decision = runAccessFor(access);
  if (access.surface === "group" || decision.agent.modelClass !== "main") {
    return false;
  }
  const state = await getState(ctx);
  const { provider } = await routeProvider({ access, state });
  const { hearsAudio } = getProvider(provider);
  if (hearsAudio === undefined) {
    return false;
  }
  const model = await runtime.runPromise(
    settledModelFor(routeView(state, provider), runDirOf(decision, state))
  );
  return model !== undefined && hearsAudio(model);
};
