import { readFileSync } from "node:fs";
import path from "node:path";

import { Option, Schema } from "effect";

import { NATIVE_SETUP } from "./provider-settings";
import type { OwnerSettings } from "./provider-settings";
import { claudeConfigDir } from "./state-roots";

/**
 * Tools a full Claude run holds only because the bot hands them to it, and
 * that the bot's own features rely on: wake-ups, messages to a sub-agent,
 * watching a background command, dynamic workflows. A `permissions.deny` in
 * the account's settings wins over the bot's settings, so a full run that
 * reads those files loses the tool.
 */
export const BOT_RELIED_TOOLS = [
  "ScheduleWakeup",
  "SendMessage",
  "Monitor",
  "Workflow",
] as const;

export type BotReliedTool = (typeof BOT_RELIED_TOOLS)[number];

/** The account's own Claude settings file, which every full run reads. */
const userSettingsFile = () => path.join(claudeConfigDir(), "settings.json");

/** The settings files a full run with its own setup reads, the most local last. */
export const claudeSettingsFiles = (projectDir: string) => [
  userSettingsFile(),
  path.join(projectDir, ".claude", "settings.json"),
  path.join(projectDir, ".claude", "settings.local.json"),
];

/** A settings file's text, empty when it cannot be read. */
export const settingsText = (file: string) => {
  try {
    return readFileSync(file, "utf-8");
  } catch {
    return "";
  }
};

const decodeDenySetting = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      permissions: Schema.optional(
        Schema.Struct({ deny: Schema.optional(Schema.Array(Schema.String)) })
      ),
    })
  )
);

/** A settings file's `permissions.deny`, none when it sets none or is not JSON. */
export const denyRules = (text: string): readonly string[] =>
  Option.match(decodeDenySetting(text), {
    onNone: () => [],
    onSome: ({ permissions }) => permissions?.deny ?? [],
  });

/**
 * Whether a deny rule takes the whole tool away: the bare name, or the name
 * with the match-all specifier `(*)`. A rule with any other specifier denies
 * only some calls, so it is not counted.
 */
export const deniesTool = (rule: string, tool: string) => {
  const trimmed = rule.trim();
  return trimmed === tool || trimmed === `${tool}(*)`;
};

/** One relied-on tool a settings file denies. */
export interface DeniedTool {
  readonly file: string;
  readonly tool: BotReliedTool;
}

/**
 * The relied-on tools the given settings files deny, each with the file that
 * denies it, in `BOT_RELIED_TOOLS` order, then file order. A file that cannot
 * be read or parsed denies nothing.
 */
export const deniedBotTools = (
  files: readonly { readonly path: string; readonly text: string }[]
): readonly DeniedTool[] => {
  const rules = files.map((file) => ({
    file: file.path,
    rules: denyRules(file.text),
  }));
  return BOT_RELIED_TOOLS.flatMap((tool) =>
    rules.flatMap((entry) =>
      entry.rules.some((rule) => deniesTool(rule, tool))
        ? [{ file: entry.file, tool }]
        : []
    )
  );
};

/**
 * What the account's settings deny of the relied-on tools in a full run with
 * its own setup: the user's file, and `projectDir`'s when one is known;
 * nothing while the owner turned Claude's own setup off, since such a run
 * reads none of those files.
 */
export const claudeDeniedBotTools = (input: {
  owner: OwnerSettings;
  projectDir: string | undefined;
}) => {
  if (input.owner[NATIVE_SETUP] === false) {
    return [];
  }
  const files =
    input.projectDir === undefined
      ? [userSettingsFile()]
      : claudeSettingsFiles(input.projectDir);
  return deniedBotTools(
    files.map((file) => ({ path: file, text: settingsText(file) }))
  );
};
