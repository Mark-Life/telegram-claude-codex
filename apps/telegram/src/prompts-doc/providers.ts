import {
  buildCodexPrompt,
  CLAUDE_CAPABILITIES,
  CODEX_CAPABILITIES,
  claudePrompt,
  isNativeRun,
  narrowAccess,
  PI_CAPABILITIES,
  piPrompt,
} from "@workspace/agent/prompts";
import type {
  PromptLanguage,
  RunAccess,
  RunOptions,
  RunUserTier,
} from "@workspace/agent/types";

import { switchLanguage } from "../i18n";
import { personaFor, userOf } from "./fixtures";
import type { Fixtures } from "./fixtures";
import type { KindId } from "./kinds";
import { mergeCombos } from "./merge";
import { segment } from "./segment";
import type { Built, Piece } from "./segment";
import type { DocSwitch, SwitchValues } from "./types";
import { NUMBER_SAMPLES, tokenize } from "./vars";

export const PROVIDERS = ["claude", "codex", "pi"] as const;
export type Provider = (typeof PROVIDERS)[number];

/** What one run kind hands a provider: its access and its request. */
export interface Scenario {
  /** Account writes forced to one mode (an API run's always wait). */
  readonly accountModes?: readonly ("confirm" | "direct")[];
  readonly access: RunAccess;
  readonly glue?: KindId;
  /** The request, built per provider (a task fire differs by provider). */
  readonly prompt: (provider: Provider) => {
    pieces: readonly Piece[];
    text: string;
  };
  readonly providers?: readonly Provider[];
  readonly threadId?: number;
  /** The tier of the user the run works for; the owner when absent. */
  readonly tier?: RunUserTier;
  /** Show only the turn: the system text is a chat run's, shown elsewhere. */
  readonly turnOnly?: boolean;
  readonly waitForBackground: boolean;
}

const CAPS = {
  claude: CLAUDE_CAPABILITIES,
  codex: CODEX_CAPABILITIES,
  pi: PI_CAPABILITIES,
} as const;

interface Toggles {
  readonly account: "confirm" | "direct" | "out" | undefined;
  readonly claudeMd: boolean;
  readonly executor: boolean | undefined;
  readonly gender: "female" | "male";
  readonly language: PromptLanguage;
  readonly memory: boolean;
  readonly resumed: boolean;
  readonly setup: boolean;
}

/** Page switches for settings that change one block, defaults first. */
export const SETTING_SWITCHES: readonly DocSwitch[] = [
  {
    key: "account",
    label: "Telegram account",
    options: [
      { label: "Logged in, writes confirmed", value: "confirm" },
      { label: "Logged in, writes direct", value: "direct" },
      { label: "Logged out", value: "out" },
    ],
  },
  {
    key: "executor",
    label: "Executor",
    options: [
      { label: "Configured", value: "on" },
      { label: "Not configured", value: "off" },
    ],
  },
  {
    key: "setup",
    label: "Own setup (Claude, pi)",
    options: [
      { label: "On", value: "on" },
      { label: "Off", value: "off" },
    ],
  },
  {
    key: "memory",
    label: "Claude auto memory",
    options: [
      { label: "On", value: "on" },
      { label: "Off", value: "off" },
    ],
  },
  {
    key: "claudeMd",
    label: "Workspace has CLAUDE.md",
    options: [
      { label: "No", value: "no" },
      { label: "Yes, without @AGENTS.md", value: "yes" },
    ],
  },
  {
    key: "codexTurn",
    label: "Codex turn",
    options: [
      { label: "First", value: "first" },
      { label: "Resumed", value: "resumed" },
    ],
  },
];

const LANGUAGES = ["ru", "en"] as const;
const GENDERS = ["male", "female"] as const;

const both = (on: boolean, first: boolean) => (on ? [first, !first] : [first]);

/** Every setting that can change this provider's text for this access. */
const togglesFor = (
  provider: Provider,
  scenario: Scenario,
  access: RunAccess
): Toggles[] => {
  const native = isNativeRun(access);
  const accounts: Toggles["account"][] = access.telegramAccount
    ? [...(scenario.accountModes ?? ["confirm", "direct"]), "out"]
    : [undefined];
  const executors: Toggles["executor"][] = access.externalTools
    ? [true, false]
    : [undefined];
  const personas = LANGUAGES.flatMap((language) =>
    GENDERS.map((gender) => ({ gender, language }))
  );
  return personas.flatMap((persona) =>
    accounts.flatMap((account) =>
      executors.flatMap((executor) =>
        both(provider === "claude" && native, false).flatMap((claudeMd) =>
          both(provider === "claude" && native, true).flatMap((memory) =>
            both(provider === "codex", false).flatMap((resumed) =>
              both(provider !== "codex" && native, true).map((setup) => ({
                ...persona,
                account,
                claudeMd,
                executor,
                memory,
                resumed,
                setup,
              }))
            )
          )
        )
      )
    )
  );
};

/** The switch values one combination of settings stands for. */
const whenOf = (
  provider: Provider,
  toggles: Toggles,
  access: RunAccess
): SwitchValues => {
  const native = isNativeRun(access);
  const when = new Map<string, string>([
    ["language", toggles.language],
    ["gender", toggles.gender],
  ]);
  if (toggles.account !== undefined) {
    when.set("account", toggles.account);
  }
  if (toggles.executor !== undefined) {
    when.set("executor", toggles.executor ? "on" : "off");
  }
  if (native && provider !== "codex") {
    when.set("setup", toggles.setup ? "on" : "off");
  }
  if (native && provider === "claude") {
    when.set("memory", toggles.memory ? "on" : "off");
    when.set("claudeMd", toggles.claudeMd ? "yes" : "no");
  }
  if (provider === "codex") {
    when.set("codexTurn", toggles.resumed ? "resumed" : "first");
  }
  return Object.fromEntries(when);
};

const CHANNELS = {
  claude: {
    system: "System prompt (appended to Claude Code's own)",
    turn: "User turn",
  },
  codex: {
    system: "",
    turn: "User turn (Codex has no system hook: standing blocks open the first turn)",
  },
  pi: { system: "System prompt (--append-system-prompt)", turn: "User turn" },
} as const;

const textsOf = (provider: Provider, opts: RunOptions, toggles: Toggles) => {
  const ownerSettings = {
    nativeMemory: toggles.memory,
    nativeSetup: toggles.setup,
  };
  const mcpServers =
    toggles.executor === true
      ? {
          executor: {
            token: "",
            tokenEnv: "",
            type: "http" as const,
            url: "",
          },
        }
      : undefined;
  const ctx =
    toggles.account === undefined || toggles.account === "out"
      ? { mcpServers, ownerSettings }
      : {
          mcpServers,
          ownerSettings,
          telegramAccount: { token: "", url: "", writes: toggles.account },
        };
  if (provider === "codex") {
    return {
      system: "",
      turn: buildCodexPrompt(
        toggles.resumed ? { ...opts, sessionId: "resumed" } : opts,
        ctx
      ),
    };
  }
  const built =
    provider === "claude" ? claudePrompt(opts, ctx) : piPrompt(opts, ctx);
  return { system: built.system, turn: built.prompt };
};

/** Build one scenario on every provider; settings become block alternatives. */
export const buildScenario = (
  scenario: Scenario,
  fixtures: Fixtures
): Built[] =>
  (scenario.providers ?? PROVIDERS).map((provider) => {
    const access = narrowAccess(scenario.access, CAPS[provider]);
    const combos = togglesFor(provider, scenario, access).map((toggles) => {
      // The host's wrappers are written in the language in use.
      switchLanguage(toggles.language);
      const request = scenario.prompt(provider);
      switchLanguage("ru");
      const pieces = request.pieces.map((piece) => ({
        ...piece,
        text: tokenize(piece.text, fixtures.literals),
      }));
      const opts: RunOptions = {
        access,
        chatId: NUMBER_SAMPLES.chatId,
        persona: personaFor(toggles),
        projectDir: toggles.claudeMd
          ? fixtures.workDirWithClaudeMd
          : fixtures.workDir,
        prompt: request.text,
        threadId: scenario.threadId ?? null,
        user: userOf(scenario.tier ?? "owner"),
        userId: NUMBER_SAMPLES.userId,
        waitForBackground: scenario.waitForBackground,
      };
      const texts = textsOf(provider, opts, toggles);
      const cut = (text: string) =>
        segment({
          glue: scenario.glue,
          pieces,
          text: tokenize(text, fixtures.literals),
        });
      return {
        parts: {
          system:
            scenario.turnOnly === true || texts.system.length === 0
              ? []
              : cut(texts.system),
          turn: cut(texts.turn),
        },
        when: whenOf(provider, toggles, access),
      };
    });
    const parts = (["system", "turn"] as const).flatMap((channel) => {
      const blocks = mergeCombos(
        combos.map((combo) => ({
          blocks: combo.parts[channel],
          when: combo.when,
        }))
      );
      return blocks.length === 0 || CHANNELS[provider][channel].length === 0
        ? []
        : [{ blocks, channel: CHANNELS[provider][channel] }];
    });
    return { parts, when: { provider } };
  });
