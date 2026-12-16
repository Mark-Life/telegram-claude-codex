import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { claudePrompt, claudeRunOptions } from "./claude-options";
import { buildCodexPrompt, codexOptions, threadOptions } from "./codex-thread";
import { piLoads, piPrompt } from "./pi-prompt";
import { piArgs } from "./pi-rpc";
import { decodeOwnerSettings } from "./provider-settings";
import type { OwnerSettings } from "./provider-settings";
import { LIGHT_ACCESS, OWNER_ACCESS } from "./types";
import type { ProviderId, RunAccess, RunOptions } from "./types";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

/** A project with its rules, and each CLI's own config dir with its rules. */
const FIXTURE = mkdtempSync(path.join(tmpdir(), "locked-runs-"));
const PROJECT_DIR = path.join(FIXTURE, "project");
const fixtureFile = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(FIXTURE, file)), { recursive: true });
  writeFileSync(path.join(FIXTURE, file), text);
};
fixtureFile("project/AGENTS.md", "# Rules\n\nAnswer briefly.\n@extra.md\n");
fixtureFile("project/extra.md", "Use metric units.\n");
fixtureFile("claude/CLAUDE.md", "Claude's global rule.\n");
fixtureFile("pi/AGENTS.md", "pi's global rule.\n");
process.env.CLAUDE_CONFIG_DIR = path.join(FIXTURE, "claude");
process.env.PI_CODING_AGENT_DIR = path.join(FIXTURE, "pi");
process.env.CODEX_HOME = path.join(FIXTURE, "codex");
afterAll(() => {
  rmSync(FIXTURE, { force: true, recursive: true });
});

const MEMBER_ACCESS = {
  adminScripts: false,
  externalTools: false,
  groupMemory: "none",
  modelClass: "light",
  persistSession: true,
  priority: "normal",
  sandbox: "workspace-write",
  telegramAccount: false,
  webSearch: true,
  workspaceMemory: "none",
} as const satisfies RunAccess;

const BUSINESS_ACCESS = {
  ...MEMBER_ACCESS,
  persistSession: false,
  sandbox: "read-only",
} as const satisfies RunAccess;

const LOCKED = {
  business: BUSINESS_ACCESS,
  group: LIGHT_ACCESS,
  member: MEMBER_ACCESS,
} as const;

const EXECUTOR_ACCESS = {
  ...OWNER_ACCESS,
  workspaceMemory: "executor",
} as const satisfies RunAccess;

const FULL = { executor: EXECUTOR_ACCESS, owner: OWNER_ACCESS } as const;

const ROWS = [
  {},
  { nativeMemory: true, nativeSetup: true },
  { nativeMemory: false, nativeSetup: false },
  { nativeMemory: false, nativeSetup: true, outputStyle: "Concise" },
] as const;

const ownerOf = (provider: ProviderId, row: OwnerSettings): OwnerSettings =>
  decodeOwnerSettings(provider, JSON.stringify(row));

const optsWith = (access: RunAccess): RunOptions => ({
  access,
  chatId: -100_222,
  persona: {
    callName: "Assistant",
    gender: "female",
    language: "en",
    owner: { name: "Owner" },
  },
  projectDir: PROJECT_DIR,
  prompt: "what is in the news",
  threadId: 7,
  user: { tier: "owner" },
  userId: 111,
});

/** A view as JSON, with paths that differ per checkout or host made stable. */
const stable = (json: string) =>
  json
    .replaceAll(REPO_ROOT, "<repo>/")
    .replaceAll(FIXTURE, "<fixture>")
    .replaceAll(homedir(), "<home>");

const JSON_INDENT = 2;

const claudeView = (access: RunAccess, owner: OwnerSettings) => {
  const opts = optsWith(access);
  const ctx = { ownerSettings: owner, telegramAccount: undefined };
  const { prompt, system } = claudePrompt(opts, ctx);
  const options = claudeRunOptions({
    abortController: new AbortController(),
    mcpServers: {},
    opts,
    owner,
    system,
  });
  return stable(
    JSON.stringify(
      {
        disallowedTools: options.disallowedTools,
        permissionMode: options.permissionMode,
        persistSession: options.persistSession,
        plugins: options.plugins,
        prompt,
        settingSources: options.settingSources,
        settings: options.settings,
        skills: options.skills,
        strictMcpConfig: options.strictMcpConfig,
        systemPrompt: options.systemPrompt,
        tools: options.tools,
      },
      null,
      JSON_INDENT
    )
  );
};

const codexView = (access: RunAccess, owner: OwnerSettings) => {
  const opts = optsWith(access);
  const ctx = { ownerSettings: owner, telegramAccount: undefined };
  return stable(
    JSON.stringify(
      {
        config: codexOptions({ access, owner }).config,
        prompt: buildCodexPrompt(opts, ctx),
        thread: threadOptions(opts),
      },
      null,
      JSON_INDENT
    )
  );
};

const piView = (access: RunAccess, owner: OwnerSettings) => {
  const opts = optsWith(access);
  const ctx = { ownerSettings: owner, telegramAccount: undefined };
  const { args, env } = piArgs({
    model: { id: "glm", provider: "modal" },
    ...piLoads({ access, owner, projectDir: opts.projectDir }),
    sandbox: access.sandbox,
    session: "session-1",
    system: "SYSTEM",
  });
  return stable(
    JSON.stringify(
      { args, env, prompt: piPrompt(opts, ctx) },
      null,
      JSON_INDENT
    )
  );
};

const VIEWS = [
  ["claude", claudeView],
  ["codex", codexView],
  ["pi", piView],
] as const satisfies readonly (readonly [
  ProviderId,
  (access: RunAccess, owner: OwnerSettings) => string,
])[];

/** A row with the native toggles left out: what an older build stored. */
const withoutToggles = (row: OwnerSettings) =>
  Object.fromEntries(
    Object.entries(row).filter(
      ([key]) => key !== "nativeMemory" && key !== "nativeSetup"
    )
  );

describe("a locked-down run starts exactly as before", () => {
  for (const [provider, view] of VIEWS) {
    for (const [kind, access] of Object.entries(LOCKED)) {
      test(`${provider}, ${kind}`, () => {
        expect(view(access, ownerOf(provider, {}))).toMatchSnapshot();
        for (const row of ROWS) {
          expect(view(access, ownerOf(provider, row))).toBe(
            view(access, ownerOf(provider, withoutToggles(row)))
          );
        }
      });
    }
  }
});

describe("a full run with the native toggles off starts exactly as before", () => {
  const off = { nativeMemory: false, nativeSetup: false };
  for (const [provider, view] of VIEWS.filter(([id]) => id !== "codex")) {
    for (const [kind, access] of Object.entries(FULL)) {
      test(`${provider}, ${kind}`, () => {
        expect(view(access, ownerOf(provider, off))).toMatchSnapshot();
      });
    }
  }
});
