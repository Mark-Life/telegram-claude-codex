import path from "node:path";

import { piSkills } from "./bot-skills";
import { nativeSetupOf } from "./native-setup";
import { piAgentDir } from "./pi-account";
import type { OwnerSettings } from "./provider-settings";
import { MEMORY_FILE } from "./rules-prompt";
import { buildRunPrompt } from "./run-prompt";
import type { PromptContext } from "./run-prompt";
import { runsInView } from "./sandbox/host";
import type { RunAccess, RunContext, RunOptions } from "./types";

/**
 * Whether a run's pi discovers the account's own setup: a full run, unless
 * the owner turned it off. pi keeps no memory of its own.
 */
export const piNative = (access: RunAccess, owner: OwnerSettings) =>
  nativeSetupOf(access, owner)?.setup === true;

/** What a run's pi child loads: its native setup, and the bot's skill files. */
export const piLoads = (input: {
  access: RunAccess;
  owner: OwnerSettings;
  projectDir: string;
}) => {
  const native = piNative(input.access, input.owner);
  return { native, skills: piSkills({ ...input, native }) };
};

/** What pi expands to a loaded skill, when a message starts with it. */
const SKILL_COMMAND = "/skill:";

/**
 * A message sent while a full run works, as pi takes it: pi runs a template
 * or an extension command a message starts with even then, so a leading `/`
 * other than `/skill:` gets a space before it. A locked-down run loads none.
 */
export const piSteered = (text: string, native: boolean) =>
  native && text.startsWith("/") && !text.startsWith(SKILL_COMMAND)
    ? ` ${text}`
    : text;

/** The prompt's non-empty parts, one paragraph each. */
const blocks = (parts: readonly string[]) =>
  parts.filter((part) => part.length > 0).join("\n\n");

/**
 * The prompt of one run and the system text, which pi gets on every start
 * (`--append-system-prompt`), so a resumed session keeps it. The text goes
 * in as data: a locked-down run loads no templates or extension commands,
 * and a full run's request follows the bot's routing block, so a leading `/`
 * a user writes never runs one of the account's (`piSteered` for a message
 * sent while it works). The exception is
 * `/skill:<name>` of a skill the run has, which pi expands only at the very
 * start of a message, taking the name up to the first space. So such a
 * request goes first, a space right after the name, and the rest of it and
 * the bot's blocks after that, which pi passes on as the skill's arguments.
 * pi reads both rules files as raw text, so a full run is told the files
 * their `@<path>` lines name.
 */
export const piPrompt = (
  opts: RunOptions,
  ctx: PromptContext & Pick<RunContext, "ownerSettings">
) => {
  const skill = opts.prompt.startsWith(SKILL_COMMAND);
  const native = nativeSetupOf(opts.access, ctx.ownerSettings);
  const userRules = path.join(piAgentDir(), MEMORY_FILE);
  const { request, routing, system } = buildRunPrompt(
    skill ? { ...opts, prompt: "" } : opts,
    // A run in the sandbox view gets no MCP servers (`openPiMcp`).
    runsInView(opts.access.sandbox) ? { ...ctx, mcpServers: undefined } : ctx,
    {
      native:
        native === undefined
          ? undefined
          : {
              memory: false,
              setup: native.setup && {
                inline: "imports",
                of: [path.join(opts.projectDir, MEMORY_FILE), userRules],
              },
            },
      userRules,
    }
  );
  if (!skill) {
    return { prompt: blocks([routing, request]), system: system.join("\n\n") };
  }
  // pi takes the skill name up to the first space, so one follows it.
  const { name = "", rest = "" } =
    /^(?<name>\S*)\s*(?<rest>.*)$/su.exec(opts.prompt)?.groups ?? {};
  return {
    prompt: `${name} ${blocks([rest, routing, request])}`,
    system: system.join("\n\n"),
  };
};
