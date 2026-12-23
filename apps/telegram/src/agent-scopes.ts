import { pinAgentScopes, stopAgentScopes } from "@workspace/agent/scope";
import { Effect } from "effect";

/**
 * Find at boot whether runs with full access can sit in systemd scopes, and
 * stop the ones an earlier bot of this clone left. The finalizer runs after
 * the drain: nothing a run started outlives the bot. The log says which.
 */
export const pinHostScopes = Effect.gen(function* () {
  const pinned = yield* Effect.promise(async () => await pinAgentScopes());
  if (pinned === undefined) {
    return yield* Effect.log(
      "Agent scopes: off, no systemd user manager; what a run leaves behind keeps running"
    );
  }
  yield* Effect.addFinalizer(() =>
    Effect.promise(async () => await stopAgentScopes())
  );
  if (!pinned.cleared) {
    yield* Effect.logWarning("Agent scopes an earlier bot left did not stop");
  }
  if (!pinned.limited) {
    yield* Effect.logWarning("Agent scopes have no memory limit");
  }
  return yield* Effect.log("Agent scopes: on");
}).pipe(Effect.withSpan("AgentScopes.pin"));
