import { afterAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { SDKSystemMessage } from "@anthropic-ai/claude-agent-sdk";

import { claudeAgents } from "./claude-agents";
import { mapClaudeMessage } from "./claude-events";
import { claudeRunOptions } from "./claude-options";
import { claudeIsolation } from "./claude-sdk";
import { codexOptions } from "./codex-thread";
import { nativeSetupOf } from "./native-setup";
import { piLoads, piSteered } from "./pi-prompt";
import { piArgs } from "./pi-rpc";
import {
  cliSettings,
  decodeOwnerSettings,
  settingFields,
} from "./provider-settings";
import type { OwnerSettings } from "./provider-settings";
import { LIGHT_ACCESS, OWNER_ACCESS } from "./types";
import type { RunAccess, RunOptions } from "./types";

const FIXTURE = mkdtempSync(path.join(tmpdir(), "native-runs-"));
const PROJECT_DIR = path.join(FIXTURE, "project");
mkdirSync(path.join(PROJECT_DIR, ".agents", "skills", "notes"), {
  recursive: true,
});
writeFileSync(
  path.join(PROJECT_DIR, ".agents", "skills", "notes", "SKILL.md"),
  "---\nname: notes\ndescription: Keep notes.\n---\n"
);
process.env.CLAUDE_CONFIG_DIR = path.join(FIXTURE, "claude");
process.env.CODEX_HOME = path.join(FIXTURE, "codex");
/** Plugin directories the runs made in `.data`, the fixture's to remove. */
const made = new Set<string>();
afterAll(() => {
  for (const root of made) {
    const skills = path.join(root, "skills");
    if (
      lstatSync(skills).isSymbolicLink() &&
      readlinkSync(skills).startsWith(FIXTURE)
    ) {
      rmSync(root, { force: true, recursive: true });
    }
  }
  rmSync(FIXTURE, { force: true, recursive: true });
});

const EXECUTOR_ACCESS = {
  ...OWNER_ACCESS,
  workspaceMemory: "executor",
} as const satisfies RunAccess;

/** The owner in the workspace forum: full access, no external tools. */
const FORUM_ACCESS = {
  ...OWNER_ACCESS,
  externalTools: false,
  telegramAccount: false,
} as const satisfies RunAccess;

const BOT_REPO = path.resolve(import.meta.dir, "../../..");

const SETUP_OFF = { nativeSetup: false };
const MEMORY_OFF = { nativeMemory: false };

const optsWith = (access: RunAccess, projectDir = PROJECT_DIR): RunOptions => ({
  access,
  chatId: 111,
  persona: {
    callName: "Assistant",
    gender: "female",
    language: "en",
    owner: { name: "Owner" },
  },
  projectDir,
  prompt: "hello",
  user: { tier: "owner" },
  userId: 111,
});

const claudeOptions = (
  access: RunAccess,
  owner: OwnerSettings,
  projectDir = PROJECT_DIR
) => {
  const options = claudeRunOptions({
    abortController: new AbortController(),
    mcpServers: {},
    opts: optsWith(access, projectDir),
    owner,
    system: "",
  });
  for (const plugin of options.plugins ?? []) {
    if (plugin.type === "local" && plugin.path.includes("claude-plugins")) {
      made.add(plugin.path);
    }
  }
  return options;
};

describe("which runs start natively", () => {
  test("the owner's and an executor's full runs, each switch on by default", () => {
    expect(nativeSetupOf(OWNER_ACCESS, {})).toEqual({
      memory: true,
      setup: true,
    });
    expect(nativeSetupOf(EXECUTOR_ACCESS, MEMORY_OFF)).toEqual({
      memory: false,
      setup: true,
    });
    expect(nativeSetupOf(OWNER_ACCESS, SETUP_OFF)).toEqual({
      memory: true,
      setup: false,
    });
  });

  test("the workspace forum keeps memory but not the account's setup", () => {
    expect(nativeSetupOf(FORUM_ACCESS, {})).toEqual({
      memory: true,
      setup: false,
    });
  });

  test("never a group run, a member's or an operator's off full access", () => {
    expect(nativeSetupOf(LIGHT_ACCESS, {})).toBeUndefined();
    expect(
      nativeSetupOf({ ...OWNER_ACCESS, sandbox: "workspace-write" }, {})
    ).toBeUndefined();
    expect(
      nativeSetupOf(
        { ...EXECUTOR_ACCESS, adminScripts: false, workspaceMemory: "none" },
        {}
      )
    ).toBeUndefined();
  });
});

describe("provider settings", () => {
  test("the bot's switches are stored beside the CLI's but never reach it", () => {
    const owner = decodeOwnerSettings(
      "claude",
      JSON.stringify({
        nativeMemory: false,
        nativeSetup: false,
        outputStyle: "Concise",
      })
    );
    expect(owner).toEqual({
      nativeMemory: false,
      nativeSetup: false,
      outputStyle: "Concise",
    });
    expect(cliSettings(owner)).toEqual({ outputStyle: "Concise" });
  });

  test("each provider offers its switches first", () => {
    expect(
      settingFields("claude")
        .slice(0, 2)
        .map(([key]) => key)
    ).toEqual(["nativeMemory", "nativeSetup"]);
    expect(settingFields("codex")[0]?.[0]).toBe("nativeMemory");
    expect(settingFields("pi").map(([key]) => key)).toEqual(["nativeSetup"]);
  });

  test("pi takes no memory switch, Codex no setup switch", () => {
    expect(decodeOwnerSettings("pi", '{"nativeMemory":false}')).toEqual({});
    expect(decodeOwnerSettings("codex", '{"nativeSetup":false}')).toEqual({});
  });
});

const argsOf = (
  access: RunAccess,
  owner: OwnerSettings,
  projectDir = PROJECT_DIR
) =>
  piArgs({
    model: { id: "m", provider: "p" },
    ...piLoads({ access, owner, projectDir }),
    sandbox: access.sandbox,
  }).args;

const skillFilesOf = (args: readonly string[]) =>
  args.flatMap((arg, index) =>
    args[index - 1] === "--skill" ? [path.basename(path.dirname(arg))] : []
  );

describe("pi flags", () => {
  test("a full run discovers the account's setup, MCP and the network still off", () => {
    for (const access of [OWNER_ACCESS, EXECUTOR_ACCESS]) {
      const args = argsOf(access, {});
      expect(args).toContain("--approve");
      expect(args).toContain("--offline");
      expect(args).toContain("--no-mcp");
      for (const flag of [
        "--no-approve",
        "--no-extensions",
        "--no-skills",
        "--no-prompt-templates",
        "--no-themes",
        "--no-context-files",
      ]) {
        expect(args).not.toContain(flag);
      }
      expect(args).toContain("--tools");
    }
  });

  test("the workspace forum loads no extensions of the account", () => {
    const args = argsOf(FORUM_ACCESS, {});
    expect(args).toContain("--no-extensions");
    expect(args).toContain("--no-skills");
    expect(args).not.toContain("--approve");
  });

  test("an executor in the bot's repo discovers skills, the bot's included", () => {
    const args = argsOf(EXECUTOR_ACCESS, {}, BOT_REPO);
    expect(args).not.toContain("--no-skills");
    expect(args).toContain("--approve");
    expect(skillFilesOf(args)).toContain("bot-access");
    expect(skillFilesOf(args)).not.toContain("self-update");
    expect(skillFilesOf(argsOf(EXECUTOR_ACCESS, {}))).toContain("self-update");
  });

  test("the owner in the bot's repo loads a skill pi finds there only once", () => {
    const args = argsOf(OWNER_ACCESS, {}, BOT_REPO);
    expect(args).not.toContain("--no-skills");
    expect(skillFilesOf(args)).toContain("bot-access");
    expect(skillFilesOf(args)).not.toContain("self-update");
    expect(skillFilesOf(argsOf(OWNER_ACCESS, {}))).toContain("self-update");
  });

  test("a full run's message sent mid-run never starts a template or command", () => {
    expect(piSteered("/deploy now", true)).toBe(" /deploy now");
    expect(piSteered("/skill:notes go", true)).toBe("/skill:notes go");
    expect(piSteered("plain", true)).toBe("plain");
    expect(piSteered("/deploy now", false)).toBe("/deploy now");
  });

  test("turned off, a full run is isolated as a locked-down one", () => {
    const args = argsOf(OWNER_ACCESS, SETUP_OFF);
    expect(args).toContain("--no-context-files");
    expect(args).toContain("--no-extensions");
    expect(args).toContain("--no-approve");
    expect(args).not.toContain("--approve");
  });
});

describe("Claude options", () => {
  test("a full run reads the account's settings and lists every skill", () => {
    const options = claudeOptions(OWNER_ACCESS, {});
    expect(options.settingSources).toEqual(["user", "project", "local"]);
    expect(options.skills).toBeUndefined();
    expect(options.strictMcpConfig).toBe(true);
    expect(options.settings).not.toHaveProperty("disableAllHooks");
    expect(options.settings).not.toHaveProperty("disableBundledSkills");
    expect(options.settings).not.toHaveProperty("autoMemoryEnabled");
    expect(options.settings).not.toHaveProperty("autoDreamEnabled");
    expect(options.settings).toMatchObject({
      cleanupPeriodDays: 3650,
      disableArtifact: true,
      disableClaudeAiConnectors: true,
      disableRemoteControl: true,
      enableWorkflows: true,
    });
  });

  test("the workspace forum reads no settings file, so no plugin of the account", () => {
    const options = claudeOptions(FORUM_ACCESS, {});
    expect(options.settingSources).toEqual([]);
    expect(options.settings).toMatchObject({ disableAllHooks: true });
    expect(options.settings).not.toHaveProperty("autoMemoryEnabled");
  });

  test("memory off keeps the account's settings but no auto memory", () => {
    const options = claudeOptions(OWNER_ACCESS, MEMORY_OFF);
    expect(options.settingSources).toEqual(["user", "project", "local"]);
    expect(options.settings).toMatchObject({
      autoDreamEnabled: false,
      autoMemoryEnabled: false,
    });
    expect(options.settings).not.toHaveProperty("disableAllHooks");
  });

  test("setup off reads no settings file and keeps the skills filter", () => {
    const options = claudeOptions(OWNER_ACCESS, SETUP_OFF);
    expect(options.settingSources).toEqual([]);
    expect(options.skills).toContain("bot:bot-tasks");
    expect(options.settings).toMatchObject({
      disableAllHooks: true,
      disableBundledSkills: true,
    });
    expect(options.settings).not.toHaveProperty("autoMemoryEnabled");
  });

  test("the bot's own switches never reach the CLI's settings", () => {
    const options = claudeOptions(OWNER_ACCESS, {
      nativeMemory: true,
      nativeSetup: true,
    });
    expect(options.settings).not.toHaveProperty("nativeMemory");
    expect(options.settings).not.toHaveProperty("nativeSetup");
  });

  test("a helper turn stays isolated", () => {
    const options = claudeIsolation();
    expect(options.settingSources).toEqual([]);
    expect(options.skills).toEqual([]);
    expect(options.settings).toMatchObject({ disableAllHooks: true });
  });

  test("an executor's bot plugin holds every bot skill, as the owner's does", () => {
    for (const access of [EXECUTOR_ACCESS, OWNER_ACCESS]) {
      const [plugin] = claudeOptions(access, {}).plugins ?? [];
      const skills = path.join(plugin?.path ?? "", "skills");
      for (const skill of ["bot-tasks", "bot-access", "self-update"]) {
        expect(existsSync(path.join(skills, skill, "SKILL.md"))).toBe(true);
      }
      expect(
        existsSync(path.join(plugin?.path ?? "", "scripts", "users-cli.ts"))
      ).toBe(true);
    }
  });

  test("workspace skills Claude finds through .claude/skills are not listed twice", () => {
    const linked = path.join(FIXTURE, "linked");
    mkdirSync(path.join(linked, ".agents", "skills", "notes"), {
      recursive: true,
    });
    writeFileSync(
      path.join(linked, ".agents", "skills", "notes", "SKILL.md"),
      "---\nname: notes\ndescription: Keep notes.\n---\n"
    );
    mkdirSync(path.join(linked, ".claude"), { recursive: true });
    symlinkSync("../.agents/skills", path.join(linked, ".claude", "skills"));
    expect(claudeOptions(OWNER_ACCESS, {}, linked).plugins).toHaveLength(1);
    expect(claudeOptions(OWNER_ACCESS, {}).plugins).toHaveLength(2);
    expect(claudeOptions(OWNER_ACCESS, SETUP_OFF, linked).skills).toContain(
      "workspace:notes"
    );
  });
});

const initFrame = (skills: string[]): SDKSystemMessage => ({
  apiKeySource: "none",
  claude_code_version: "2.1.330",
  cwd: PROJECT_DIR,
  mcp_servers: [],
  model: "claude",
  output_style: "default",
  permissionMode: "bypassPermissions",
  plugins: [],
  session_id: "s-1",
  skills,
  slash_commands: [],
  subtype: "init",
  tools: [],
  type: "system",
  uuid: crypto.randomUUID(),
});

const initialize = (frame: SDKSystemMessage, userSkills: boolean) => [
  ...mapClaudeMessage(frame, {
    agents: claudeAgents(),
    initialized: false,
    lastText: "",
    sessionId: "",
    userSkills,
  }),
];

describe("Claude's init check", () => {
  test("a run that reads the account's settings may list its skills", () => {
    expect(initialize(initFrame(["pr-issue", "bot:bot-tasks"]), true)).toEqual([
      { kind: "session_init", sessionId: "s-1" },
    ]);
  });

  test("an isolated run listing them still fails", () => {
    expect(() => initialize(initFrame(["pr-issue"]), false)).toThrow(
      "pr-issue"
    );
  });
});

describe("Codex config", () => {
  test("a full run keeps Codex's memory unless the owner turns it off", () => {
    expect(
      codexOptions({ access: OWNER_ACCESS, owner: {} }).config
    ).not.toHaveProperty("memories");
    const off = codexOptions({
      access: OWNER_ACCESS,
      owner: MEMORY_OFF,
    }).config;
    expect(off).toMatchObject({
      features: { memories: false },
      memories: { generate_memories: false, use_memories: false },
    });
    expect(off).not.toHaveProperty("nativeMemory");
  });

  test("a locked-down run is never told about memory", () => {
    expect(
      codexOptions({ access: LIGHT_ACCESS, owner: MEMORY_OFF }).config
    ).not.toHaveProperty("memories");
  });
});
