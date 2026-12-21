import { isOperatorRun } from "./bot-skills";
import { NATIVE_MEMORY, NATIVE_SETUP } from "./provider-settings";
import type { OwnerSettings } from "./provider-settings";
import type { RunAccess } from "./types";

/**
 * What a full run loads of the account's own CLI setup, as a terminal on
 * this machine would: `setup` its settings, rules files, skills,
 * extensions and, on Claude, MCP servers, `memory` the CLI's own memory. Each is on unless the owner
 * turned it off (`/settings`). A run without external tools (the workspace
 * forum) has no `setup`: the account's plugins and extensions are external
 * tools, and Claude and pi cannot load its settings without them. Codex
 * turns its plugins and apps off by itself (`codexFeatures`).
 */
export interface NativeSetup {
  readonly memory: boolean;
  readonly setup: boolean;
}

/**
 * Whether a run starts its CLI natively: the owner's or an executor's, on
 * the whole machine. Every other run stays locked down: sandboxed, given
 * only what the bot injects.
 */
export const isNativeRun = (access: RunAccess) =>
  isOperatorRun(access) && access.sandbox === "danger-full-access";

/** A run's native setup, or undefined for a locked-down run. */
export const nativeSetupOf = (
  access: RunAccess,
  owner: OwnerSettings
): NativeSetup | undefined =>
  isNativeRun(access)
    ? {
        memory: owner[NATIVE_MEMORY] !== false,
        setup: access.externalTools && owner[NATIVE_SETUP] !== false,
      }
    : undefined;
