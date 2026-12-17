import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { claudePrompt, claudeWakes } from "./claude-options";
import { buildCodexPrompt } from "./codex-thread";
import { buildExecutorMcpServers } from "./executor-mcp";
import { piPrompt } from "./pi-prompt";
import { OPENERS } from "./prompt-copy/run";
import type { OwnerSettings } from "./provider-settings";
import { splitRunPrompt } from "./run-prompt";
import { LIGHT_ACCESS, OWNER_ACCESS } from "./types";
import type { RunAccess, RunOptions } from "./types";
import { claudeReaches } from "./workspace-rules";

const FIXTURE = mkdtempSync(path.join(tmpdir(), "native-prompt-"));
const CLAUDE_DIR = path.join(FIXTURE, "claude");
const PI_DIR = path.join(FIXTURE, "pi");
const write = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(FIXTURE, file)), { recursive: true });
  writeFileSync(path.join(FIXTURE, file), text);
};
write("plain/AGENTS.md", "Workspace rule: answer in haiku.\n");
write("plain/CLAUDE.md", "Project Claude rule.\n");
write("bare/AGENTS.md", "Bare rule.\n");
write("nomem/AGENTS.md", "No-memory rule.\n");
write("nomem/.claude/settings.json", '{"autoMemoryEnabled": false}\n');
write("imported/AGENTS.md", "Imported rule.\n");
write("imported/.claude/CLAUDE.md", "@../AGENTS.md\n");
write("deep/AGENTS.md", "Deep rule.\n");
write("deep/CLAUDE.md", "See @docs/one.md for more.\n");
write("deep/docs/one.md", "@two.md\n");
write("deep/docs/two.md", "@../AGENTS.md\n");
write("claude/CLAUDE.md", "Global Claude rule.\n");
write("pi/AGENTS.md", "Global pi rule.\n");
write(
  "claude-deny/settings.json",
  '{"permissions": {"deny": ["SendMessage", "ScheduleWakeup"]}}\n'
);
write("imports/AGENTS.md", "Workspace import rule.\n@notes/context.md\n");
write("imports/notes/context.md", "Imported context rule.\n@deeper.md\n");
write("imports/notes/deeper.md", "Nested import rule.\n");
write("pi-imports/AGENTS.md", "Global pi rule.\n@~/no-such-file.md\n@one.md\n");
write("pi-imports/one.md", "Global imported rule.\n");
process.env.CLAUDE_CONFIG_DIR = CLAUDE_DIR;
process.env.PI_CODING_AGENT_DIR = PI_DIR;
process.env.CODEX_HOME = path.join(FIXTURE, "codex");
afterAll(() => {
  rmSync(FIXTURE, { force: true, recursive: true });
});

const EXECUTOR_ACCESS = {
  ...OWNER_ACCESS,
  workspaceMemory: "executor",
} as const satisfies RunAccess;

const RULES_TAG = "<rules file=";

const optsWith = (
  project: string,
  access: RunAccess = OWNER_ACCESS
): RunOptions => ({
  access,
  chatId: 111,
  persona: {
    callName: "Assistant",
    gender: "female",
    language: "en",
    owner: { name: "Owner" },
  },
  projectDir: path.join(FIXTURE, project),
  prompt: "hello",
  user: { tier: "owner" },
  userId: 111,
});

const ctxOf = (ownerSettings: OwnerSettings) => ({
  ownerSettings,
  telegramAccount: undefined,
});

const claudeSystem = (project: string, owner: OwnerSettings = {}) =>
  claudePrompt(optsWith(project), ctxOf(owner)).system;

const reaches = (project: string) =>
  claudeReaches({
    configDir: CLAUDE_DIR,
    file: path.join(FIXTURE, project, "AGENTS.md"),
    projectDir: path.join(FIXTURE, project),
  });

describe("claudeReaches", () => {
  test("a project with a CLAUDE.md that names no AGENTS.md does not read it", () => {
    expect(reaches("plain")).toBe(false);
  });

  test("a project with no CLAUDE.md of its own reads its AGENTS.md", () => {
    expect(reaches("bare")).toBe(true);
  });

  test("an import from .claude/CLAUDE.md reaches it", () => {
    expect(reaches("imported")).toBe(true);
  });

  test("so does an import inside a sentence, through nested files", () => {
    expect(reaches("deep")).toBe(true);
  });
});

describe("Claude's rules block in a full run", () => {
  test("the workspace's AGENTS.md goes inline, the user's CLAUDE.md does not", () => {
    const system = claudeSystem("plain");
    expect(system).toContain("Workspace rule: answer in haiku.");
    expect(system).not.toContain("Global Claude rule.");
  });

  test("a workspace a CLAUDE.md imports is not told twice", () => {
    const system = claudeSystem("imported");
    expect(system).not.toContain("Imported rule.");
    expect(system).not.toContain(RULES_TAG);
  });

  test("nor one Claude reads for want of a CLAUDE.md", () => {
    const system = claudeSystem("bare");
    expect(system).not.toContain("Bare rule.");
    expect(system).not.toContain(RULES_TAG);
  });

  test("setup off tells both files inline", () => {
    const system = claudeSystem("imported", { nativeSetup: false });
    expect(system).toContain("Imported rule.");
    expect(system).toContain("Global Claude rule.");
  });

  test("an executor is told the same rules", () => {
    const { system } = claudePrompt(
      optsWith("plain", EXECUTOR_ACCESS),
      ctxOf({})
    );
    expect(system).toContain("Workspace rule: answer in haiku.");
    expect(system).toContain("use your bot-* skills");
    expect(system).toContain("self-update skill");
  });
});

const withDeny = <T>(run: () => T) => {
  process.env.CLAUDE_CONFIG_DIR = path.join(FIXTURE, "claude-deny");
  const result = run();
  process.env.CLAUDE_CONFIG_DIR = CLAUDE_DIR;
  return result;
};

describe("Claude's wake-ups in a full run that waits", () => {
  const waiting = { ...optsWith("plain"), waitForBackground: true };

  test("a run that waits may wake itself", () => {
    expect(claudeWakes(waiting, {})).toBe(true);
  });

  test("a user settings.json that denies ScheduleWakeup takes it away", () => {
    expect(withDeny(() => claudeWakes(waiting, {}))).toBe(false);
  });

  test("setup off reads no settings file, so the wake-up stays", () => {
    const owner = { nativeSetup: false };
    expect(withDeny(() => claudeWakes(waiting, owner))).toBe(true);
  });
});

describe("pi's rules block in a full run", () => {
  test("pi reads every rules file itself", () => {
    const { system } = piPrompt(optsWith("plain"), ctxOf({}));
    expect(system).not.toContain("Workspace rule: answer in haiku.");
    expect(system).not.toContain("Global pi rule.");
    expect(system).not.toContain(RULES_TAG);
  });

  test("the files @ lines name go inline, as pi reads its rules as raw text", () => {
    process.env.PI_CODING_AGENT_DIR = path.join(FIXTURE, "pi-imports");
    const { system } = piPrompt(optsWith("imports"), ctxOf({}));
    process.env.PI_CODING_AGENT_DIR = PI_DIR;
    expect(system).not.toContain("Workspace import rule.");
    expect(system).not.toContain("Global pi rule.");
    expect(system).toContain("Imported context rule.");
    expect(system).toContain("Nested import rule.");
    expect(system).toContain("Global imported rule.");
    expect(system).not.toContain("no-such-file");
  });

  test("setup off tells both files inline", () => {
    const { system } = piPrompt(
      optsWith("plain"),
      ctxOf({ nativeSetup: false })
    );
    expect(system).toContain("Workspace rule: answer in haiku.");
    expect(system).toContain("Global pi rule.");
  });
});

describe("Codex's rules block in a full run", () => {
  test("Codex reads the rules itself", () => {
    const owners: readonly OwnerSettings[] = [{}, { nativeMemory: false }];
    for (const owner of owners) {
      const prompt = buildCodexPrompt(optsWith("plain"), ctxOf(owner));
      expect(prompt).not.toContain("Workspace rule: answer in haiku.");
      expect(prompt).not.toContain(RULES_TAG);
    }
  });
});

describe("Codex's imports in a full run", () => {
  test("the files @ lines name go inline, as Codex reads AGENTS.md as raw text", () => {
    const prompt = buildCodexPrompt(optsWith("imports"), ctxOf({}));
    expect(prompt).not.toContain("Workspace import rule.");
    expect(prompt).toContain("Imported context rule.");
    expect(prompt).toContain("Nested import rule.");
  });
});

describe("history import", () => {
  test("a full run's prompt is still a main run's", () => {
    const prompt = buildCodexPrompt(optsWith("plain"), ctxOf({}));
    expect(splitRunPrompt(prompt)).toEqual({
      fromMainRun: true,
      request: "hello",
    });
  });
});

describe("Executor first", () => {
  const mcpServers = buildExecutorMcpServers({
    token: "key",
    url: "https://executor.example/mcp",
  });
  const withExecutor = { ...ctxOf({}), mcpServers };
  const texts = (opts: RunOptions, ctx: typeof withExecutor) => [
    claudePrompt(opts, ctx).system,
    piPrompt(opts, ctx).system,
    buildCodexPrompt(opts, ctx),
  ];

  test("a run with Executor wired is told to try it first", () => {
    for (const text of texts(optsWith("plain"), withExecutor)) {
      expect(text).toContain(OPENERS.en.executor);
    }
  });

  test("no line without Executor or without external tools", () => {
    const light = optsWith("plain", LIGHT_ACCESS);
    for (const text of [
      ...texts(optsWith("plain"), { ...withExecutor, mcpServers: undefined }),
      ...texts(light, withExecutor),
    ]) {
      expect(text).not.toContain(OPENERS.en.executor);
    }
  });

  test("the history import drops the line", () => {
    const prompt = buildCodexPrompt(optsWith("plain"), withExecutor);
    expect(splitRunPrompt(prompt).request).toBe("hello");
  });
});
