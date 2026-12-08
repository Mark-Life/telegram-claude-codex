import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { claudePrompt, claudeWakes } from "./claude-options";
import { buildCodexPrompt } from "./codex-thread";
import { piPrompt } from "./pi-prompt";
import type { OwnerSettings } from "./provider-settings";
import { splitRunPrompt } from "./run-prompt";
import { OWNER_ACCESS } from "./types";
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

const SAVE_RULE = "write it into that file yourself";
const GUARDRAIL = "never edit the bot's own code to store one";
const SKILL_FOLDER = ".agents/skills/<slug>/SKILL.md";

const optsWith = (
  project: string,
  access: RunAccess = OWNER_ACCESS
): RunOptions => ({
  access,
  chatId: 111,
  persona: { callName: "Саша", gender: "female", ownerName: undefined },
  projectDir: path.join(FIXTURE, project),
  prompt: "hello",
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
    expect(system).toContain("which your CLI does not load by itself");
    expect(system).not.toContain("Global Claude rule.");
    expect(system).toContain(GUARDRAIL);
    expect(system).not.toContain(SAVE_RULE);
    expect(system).not.toContain(SKILL_FOLDER);
  });

  test("a workspace a CLAUDE.md imports is not told twice", () => {
    const system = claudeSystem("imported");
    expect(system).not.toContain("Imported rule.");
    expect(system).toContain("which your CLI loads by itself");
  });

  test("nor one Claude reads for want of a CLAUDE.md", () => {
    const system = claudeSystem("bare");
    expect(system).not.toContain("Bare rule.");
    expect(system).toContain("which your CLI loads by itself");
  });

  test("memory off teaches where a rule goes", () => {
    const system = claudeSystem("plain", { nativeMemory: false });
    expect(system).toContain(SAVE_RULE);
    expect(system).not.toContain(SKILL_FOLDER);
  });

  test("so does memory the account's own settings turn off", () => {
    expect(claudeSystem("nomem")).toContain(SAVE_RULE);
    expect(claudeSystem("nomem", { nativeSetup: false })).not.toContain(
      SAVE_RULE
    );
  });

  test("setup off tells both files inline, as before", () => {
    const system = claudeSystem("imported", {
      nativeMemory: false,
      nativeSetup: false,
    });
    expect(system).toContain("Imported rule.");
    expect(system).toContain("Global Claude rule.");
    expect(system).toContain(SAVE_RULE);
    expect(system).toContain(SKILL_FOLDER);
  });

  test("setup off with memory on keeps the files inline, not the save rule", () => {
    const system = claudeSystem("plain", { nativeSetup: false });
    expect(system).toContain("Global Claude rule.");
    expect(system).not.toContain(SAVE_RULE);
    expect(system).toContain(GUARDRAIL);
    expect(system).toContain(SKILL_FOLDER);
  });

  test("an executor is told the same rules", () => {
    const { system } = claudePrompt(
      optsWith("plain", EXECUTOR_ACCESS),
      ctxOf({})
    );
    expect(system).toContain("Workspace rule: answer in haiku.");
    expect(system).toContain("bot-access");
    expect(system).toContain("upstream-sync");
  });
});

const withDeny = <T>(run: () => T) => {
  process.env.CLAUDE_CONFIG_DIR = path.join(FIXTURE, "claude-deny");
  const result = run();
  process.env.CLAUDE_CONFIG_DIR = CLAUDE_DIR;
  return result;
};

describe("Claude's wake-ups in a full run that waits", () => {
  const WAKEUP = "ScheduleWakeup is only for";
  const waiting = { ...optsWith("plain"), waitForBackground: true };

  test("a run that waits is told how to use its wake-up", () => {
    expect(claudeWakes(waiting, {})).toBe(true);
    expect(claudePrompt(waiting, ctxOf({})).system).toContain(WAKEUP);
  });

  test("a user settings.json that denies ScheduleWakeup takes it away", () => {
    expect(withDeny(() => claudeWakes(waiting, {}))).toBe(false);
    const { system } = withDeny(() => claudePrompt(waiting, ctxOf({})));
    expect(system).not.toContain(WAKEUP);
  });

  test("setup off reads no settings file, so the wake-up stays", () => {
    const owner = { nativeSetup: false };
    expect(withDeny(() => claudeWakes(waiting, owner))).toBe(true);
  });
});

describe("pi's rules block in a full run", () => {
  test("pi reads every rules file itself, but keeps no memory", () => {
    const { system } = piPrompt(optsWith("plain"), ctxOf({}));
    expect(system).not.toContain("Workspace rule: answer in haiku.");
    expect(system).not.toContain("Global pi rule.");
    expect(system).toContain("which your CLI loads by itself");
    expect(system).toContain(SAVE_RULE);
    expect(system).not.toContain(SKILL_FOLDER);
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
    expect(system).toContain("but not the files their @<path> lines name");
    expect(system).not.toContain("all of which your CLI loads by itself");
  });

  test("setup off tells both files inline and points at the skills folder", () => {
    const { system } = piPrompt(
      optsWith("plain"),
      ctxOf({ nativeSetup: false })
    );
    expect(system).toContain("Workspace rule: answer in haiku.");
    expect(system).toContain("Global pi rule.");
    expect(system).toContain("Your skills list does not show the skills");
  });
});

describe("Codex's rules block in a full run", () => {
  test("Codex reads the rules itself, and a rule to keep goes into AGENTS.md", () => {
    const owners: readonly OwnerSettings[] = [{}, { nativeMemory: false }];
    for (const owner of owners) {
      const prompt = buildCodexPrompt(optsWith("plain"), ctxOf(owner));
      expect(prompt).not.toContain("Read it before you act");
      expect(prompt).not.toContain("Workspace rule: answer in haiku.");
      expect(prompt).toContain(SAVE_RULE);
      expect(prompt).toContain(GUARDRAIL);
      expect(prompt).not.toContain(SKILL_FOLDER);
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
