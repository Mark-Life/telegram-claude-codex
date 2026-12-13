import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { RunPersona } from "@workspace/agent/types";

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

export const BASE_PERSONA: RunPersona = {
  callName: token("callName"),
  gender: "male",
  ownerName: token("ownerName"),
};

/** The persona switches and the persona each value pair stands for. */
export const PERSONAS = [
  { persona: BASE_PERSONA, when: { gender: "male", owner: "set" } },
  {
    persona: { ...BASE_PERSONA, gender: "female" },
    when: { gender: "female", owner: "set" },
  },
  {
    persona: { ...BASE_PERSONA, ownerName: undefined },
    when: { gender: "male", owner: "unset" },
  },
  {
    persona: { ...BASE_PERSONA, gender: "female", ownerName: undefined },
    when: { gender: "female", owner: "unset" },
  },
] as const satisfies readonly {
  persona: RunPersona;
  when: Record<string, string>;
}[];
