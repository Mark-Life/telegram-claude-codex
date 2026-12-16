import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type {
  PromptLanguage,
  RunPerson,
  RunPersona,
  RunUser,
  RunUserTier,
} from "@workspace/agent/types";

import { REPO_ROOT } from "./sources";
import { FIXTURE_TIME, NUMBER_SAMPLES, token } from "./vars";

/**
 * Directories a run reads rules from, filled with placeholder text. The CLI
 * dirs come from env, so the page never shows this machine's own rules.
 */
export interface Fixtures {
  /** Literals in built text, each swapped for its variable; a path before its prefix. */
  readonly literals: readonly (readonly [string, string])[];
  /** A workspace with `AGENTS.md` only: Claude reads it itself. */
  readonly workDir: string;
  /** A workspace whose `CLAUDE.md` does not import `AGENTS.md`. */
  readonly workDirWithClaudeMd: string;
}

const write = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

const workspace = (dir: string) => {
  write(
    path.join(dir, "AGENTS.md"),
    `${token("workspaceRules")}\n@notes/extra.md\n`
  );
  write(path.join(dir, "notes/extra.md"), `${token("importedRules")}\n`);
};

export const writeFixtures = (): Fixtures => {
  const root = mkdtempSync(path.join(tmpdir(), "prompts-doc-"));
  const dirs = {
    claude: path.join(root, "claude"),
    codex: path.join(root, "codex"),
    pi: path.join(root, "pi"),
    ws: path.join(root, "ws"),
    wsClaude: path.join(root, "ws-claude"),
  };
  workspace(dirs.ws);
  workspace(dirs.wsClaude);
  write(path.join(dirs.wsClaude, "CLAUDE.md"), "(the project's CLAUDE.md)\n");
  write(path.join(dirs.claude, "CLAUDE.md"), `${token("userRules")}\n`);
  write(path.join(dirs.codex, "AGENTS.md"), `${token("userRules")}\n`);
  write(path.join(dirs.pi, "AGENTS.md"), `${token("userRules")}\n`);
  process.env.CLAUDE_CONFIG_DIR = dirs.claude;
  process.env.CODEX_HOME = dirs.codex;
  process.env.PI_CODING_AGENT_DIR = dirs.pi;
  return {
    literals: [
      [dirs.wsClaude, "workDir"],
      [dirs.ws, "workDir"],
      [dirs.claude, "claudeDir"],
      [dirs.codex, "codexHome"],
      [dirs.pi, "piDir"],
      [REPO_ROOT, "repoRoot"],
      [new Date(FIXTURE_TIME).toISOString(), "dateTime"],
      ...Object.entries(NUMBER_SAMPLES).map(
        ([key, value]) => [String(value), key] as const
      ),
    ],
    workDir: dirs.ws,
    workDirWithClaudeMd: dirs.wsClaude,
  };
};

/** The bot's owner, as every run names them. */
const OWNER: RunPerson = {
  id: NUMBER_SAMPLES.ownerId,
  name: token("ownerName"),
  username: token("ownerUsername"),
};

/** The persona of one language and gender. */
export const personaFor = (input: {
  gender: RunPersona["gender"];
  language: PromptLanguage;
}): RunPersona => ({
  callName: token("callName"),
  gender: input.gender,
  language: input.language,
  owner: OWNER,
});

/** The user a run works for: the owner, or another person of `tier`. */
export const userOf = (tier: RunUserTier): RunUser =>
  tier === "owner"
    ? { ...OWNER, tier }
    : {
        id: NUMBER_SAMPLES.userId,
        name: token("userName"),
        tier,
        username: token("userUsername"),
      };
