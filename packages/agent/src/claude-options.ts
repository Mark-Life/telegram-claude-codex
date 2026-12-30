import path from "node:path";

import type { Options, StopHookInput } from "@anthropic-ai/claude-agent-sdk";
import { Option, Schema } from "effect";

import { claudeBotSkills } from "./bot-skills";
import {
  claudeSettingsFiles,
  deniesTool,
  denyRules,
  settingsText,
} from "./claude-denies";
import { claudeEffort, claudeModelRow } from "./claude-models";
import { claudeOwnMcpServers } from "./claude-own-mcp";
import type { ClaudeSandbox } from "./claude-sandbox";
import { claudeIsolation, inertCommand, inertPrompt } from "./claude-sdk";
import { nativeSetupOf } from "./native-setup";
import { TASK_OWN_MCP } from "./provider-settings";
import type { OwnerSettings } from "./provider-settings";
import { MEMORY_FILE } from "./rules-prompt";
import type { NativeRules } from "./rules-prompt";
import { runEnv } from "./run-env";
import { buildRunPrompt } from "./run-prompt";
import type { PromptContext } from "./run-prompt";
import { credentialViewPostures } from "./sandbox/host";
import { claudeConfigDir } from "./state-roots";
import { AUTO_MODEL, DEFAULT_MODEL } from "./types";
import type {
  ProviderCapabilities,
  ProviderWiring,
  RunContext,
  RunOptions,
} from "./types";
import { claudeReaches } from "./workspace-rules";

/**
 * What the Claude provider supports. Executor and the owner's Telegram
 * account come through in-process proxies, group memory over stdio
 * (`claude-mcp-proxy.ts`).
 */
export const CLAUDE_CAPABILITIES = {
  autoModel: true,
  compaction: true,
  cost: false,
  externalTools: true,
  groupMemory: true,
  planMode: false,
  get postures() {
    // Its file tools and Bash run in the same view as the real credentials
    // file, which stays bound so the run bills the subscription; `none` has
    // no local tools (web search runs at Anthropic).
    return credentialViewPostures();
  },
  sessionsInView: false,
  telegramAccount: true,
} satisfies ProviderCapabilities & ProviderWiring;

/** Who started the child, for Anthropic's own client stats. */
const CLIENT_APP = "owner-telegram-bot";

/** The model option: a real slug, never the default or auto sentinels. */
const modelOf = (model: string | undefined) =>
  model === undefined || model === DEFAULT_MODEL || model === AUTO_MODEL
    ? undefined
    : model;

/** No local tools at all: only web search, which runs at Anthropic. */
const noneTools = (webSearch: boolean) => (webSearch ? ["WebSearch"] : []);

/** What makes a turn's text inert for this run: see `claudePrompt`. */
export const claudeInert = (opts: RunOptions) =>
  opts.access.sandbox === "danger-full-access" ? inertCommand : inertPrompt;

/**
 * Whether a run stays open past its last result for background work it
 * started: asked for by the host, and on full access, the only posture that
 * holds background tools at all.
 */
export const claudeWaits = (opts: RunOptions) =>
  opts.waitForBackground === true &&
  opts.access.sandbox === "danger-full-access";

/**
 * What a run loads of the account's own setup (`nativeSetupOf`): only a
 * full run does. The owner's settings are absent for a helper turn.
 */
export const claudeNative = (opts: RunOptions, owner?: OwnerSettings) =>
  nativeSetupOf(opts.access, owner ?? {});

const decodeMemorySetting = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ autoMemoryEnabled: Schema.optional(Schema.Boolean) })
  )
);

/** A settings file's `autoMemoryEnabled`, none when it sets none. */
const memorySettingIn = (file: string): readonly boolean[] =>
  Option.match(decodeMemorySetting(settingsText(file)), {
    onNone: () => [],
    onSome: ({ autoMemoryEnabled }) =>
      autoMemoryEnabled === undefined ? [] : [autoMemoryEnabled],
  });

/**
 * Whether a run that waits can set a wake-up. A deny from any settings file
 * wins over the flag settings that hand `ScheduleWakeup` to the run, so a
 * full run that reads the account's own files loses it when one denies it.
 */
export const claudeWakes = (opts: RunOptions, owner?: OwnerSettings) =>
  claudeWaits(opts) &&
  !(
    claudeNative(opts, owner)?.setup === true &&
    claudeSettingsFiles(opts.projectDir)
      .flatMap((file) => denyRules(settingsText(file)))
      .some((rule) => deniesTool(rule, "ScheduleWakeup"))
  );

/**
 * Whether a run starts the account's own MCP servers: with the own setup,
 * and a recurring task only when the owner asked (`taskOwnMcp`).
 */
const claudeStartsOwnMcp = (opts: RunOptions, owner?: OwnerSettings) =>
  claudeNative(opts, owner)?.setup === true &&
  (opts.recurringTask !== true || owner?.[TASK_OWN_MCP] === true);

/**
 * Whether a full run's Claude keeps its auto memory: on unless the owner
 * turned it off, or the account's own settings files do, the most local
 * one deciding, when the run reads them.
 */
const claudeRemembers = (input: {
  memory: boolean;
  projectDir: string;
  setup: boolean;
}) => {
  if (!input.memory) {
    return false;
  }
  if (!input.setup) {
    return true;
  }
  const set = claudeSettingsFiles(input.projectDir).flatMap(memorySettingIn);
  return set.at(-1) ?? true;
};

/**
 * What a full run's Claude does by itself, for the prompt: keep its auto
 * memory, and with the account's settings read every `CLAUDE.md` it finds,
 * and a project's `AGENTS.md` where it has none, which leaves the
 * workspace's `AGENTS.md` to be told inline otherwise.
 */
const claudeRules = (
  opts: RunOptions,
  owner?: OwnerSettings
): NativeRules | undefined => {
  const native = claudeNative(opts, owner);
  return native === undefined
    ? undefined
    : {
        memory: claudeRemembers({ ...native, projectDir: opts.projectDir }),
        setup: native.setup && {
          inline: claudeReaches({
            configDir: claudeConfigDir(),
            file: path.join(opts.projectDir, MEMORY_FILE),
            projectDir: opts.projectDir,
          })
            ? "none"
            : "rules",
        },
      };
};

/**
 * The prompt of one turn and the system text. Claude takes standing
 * instructions in the system prompt, sent on every turn so a resumed session
 * keeps them; the routing block and the request are the turn itself. A full
 * access run can read any file anyway, so its `@` mentions stay as written:
 * `@username` and `@scope/pkg` reach its tools unchanged.
 */
export const claudePrompt = (
  opts: RunOptions,
  ctx: PromptContext & Pick<RunContext, "ownerSettings">
) => {
  const { request, routing, system } = buildRunPrompt(opts, ctx, {
    native: claudeRules(opts, ctx.ownerSettings),
    userRules: path.join(claudeConfigDir(), "CLAUDE.md"),
  });
  const prompt = [routing, request].filter((part) => part.length > 0);
  return {
    prompt: claudeInert(opts)(prompt.join("\n\n")),
    system: system.join("\n\n"),
  };
};

/**
 * The options of one run, every value fixed rather than left to a default.
 * Permission prompts are off: nobody would answer them, and the boundary is
 * the posture (the bwrap view, or the whole machine for full access). A run
 * that waits for background work hears every main-thread `Stop` through
 * `onStop`: the hook lists what is still pending just before each result.
 * A run with the account's own setup gets its MCP servers too (a recurring
 * task's only on the owner's say); the bot's win on the same name, since they
 * carry the bot's keys and gates.
 */
export const claudeRunOptions = (input: {
  abortController: AbortController;
  mcpServers: NonNullable<Options["mcpServers"]>;
  onStop?: (stop: StopHookInput) => void;
  opts: RunOptions;
  /** The owner's settings (`/settings`); absent keeps every default. */
  owner?: OwnerSettings;
  sandbox?: ClaudeSandbox;
  system: string;
}): Options => {
  const { access } = input.opts;
  const model = modelOf(input.opts.model);
  const row = claudeModelRow(model);
  const waits = claudeWaits(input.opts);
  const native = claudeNative(input.opts, input.owner);
  const ownMcpServers = claudeStartsOwnMcp(input.opts, input.owner)
    ? claudeOwnMcpServers(input.opts.projectDir)
    : undefined;
  const options: Options = {
    ...claudeIsolation(access.sandbox, {
      native,
      owner: input.owner,
      wakeups: claudeWakes(input.opts, input.owner),
    }),
    abortController: input.abortController,
    allowDangerouslySkipPermissions: true,
    cwd: input.opts.projectDir,
    env: {
      ...runEnv({
        access,
        granted: input.opts.grantedAccess ?? access,
        provider: "claude",
        stamp: input.opts.taskAuthor,
      }),
      CLAUDE_AGENT_SDK_CLIENT_APP: CLIENT_APP,
      DISABLE_AUTOUPDATER: "1",
    },
    includePartialMessages: false,
    mcpServers: { ...ownMcpServers, ...input.mcpServers },
    permissionMode: "bypassPermissions",
    // A run that waits keeps its session, so a restart can resume it; the
    // host drops a fresh task fire's transcript at its end.
    persistSession: access.persistSession || waits,
    ...claudeBotSkills(access, input.opts.projectDir, native?.setup === true),
    systemPrompt: {
      append: input.system,
      preset: "claude_code",
      snapshot: true,
      type: "preset",
    },
    tools:
      access.sandbox === "none"
        ? noneTools(access.webSearch)
        : { preset: "claude_code", type: "preset" },
  };
  if (model !== undefined) {
    options.model = model;
  }
  const effort = claudeEffort(model, input.opts.effort);
  if (effort !== undefined) {
    options.effort = effort;
  }
  if (row?.supportsAdaptiveThinking !== false) {
    options.thinking = { display: "summarized", type: "adaptive" };
  }
  const { sessionId } = input.opts;
  if (sessionId !== undefined && sessionId.length > 0) {
    options.resume = sessionId;
  }
  if (input.sandbox !== undefined) {
    options.spawnClaudeCodeProcess = input.sandbox.spawn;
  }
  const { onStop } = input;
  if (onStop !== undefined) {
    // SDK callback hooks fire even with `disableAllHooks`, which covers only
    // hooks from settings files, and beside the account's own in a full run.
    options.hooks = {
      Stop: [
        {
          hooks: [
            async (hook) => {
              if (
                hook.hook_event_name === "Stop" &&
                hook.agent_id === undefined
              ) {
                onStop(hook);
              }
              return await Promise.resolve({});
            },
          ],
        },
      ],
    };
  }
  if (access.sandbox === "workspace-write") {
    // The view reaches only Anthropic, so a fetch from the CLI always fails.
    options.disallowedTools = ["WebFetch"];
  }
  return options;
};
