import path from "node:path";

import { inlineImports, inlineRules } from "./workspace-rules";

/** Name of the user's own rules file, at the root of the directory a run works in. */
export const MEMORY_FILE = "AGENTS.md";

/**
 * What of the user's rules a CLI that loads its own setup still misses, so
 * it is told inline: nothing (`none`), the workspace's rules file, which
 * Claude reads only where it finds no `CLAUDE.md` or through an import
 * (`rules`), or the files the `@<path>` lines of `of` name, which pi and
 * Codex read as raw text (`imports`).
 */
export type NativeInline =
  | { readonly inline: "none" }
  | { readonly inline: "rules" }
  | { readonly inline: "imports"; readonly of: readonly string[] };

/**
 * What a full run's CLI loads of the user's own setup by itself
 * (`nativeSetupOf`), as the prompt needs it. `memory`: the CLI keeps its own
 * memory. `setup`: it loads the user's rules files and lists their skills
 * itself, less what `NativeInline` says it misses. False when it loads
 * neither, as a locked-down CLI.
 */
export interface NativeRules {
  readonly memory: boolean;
  readonly setup: false | NativeInline;
}

/** The input the rules block is built from, per provider. */
export interface RulesInput {
  /** The provider's own setup in a full run; absent loads none of it. */
  readonly native?: NativeRules;
  readonly projectDir: string;
  /** The CLI's user-level rules file, told inline when it loads no rules. */
  readonly userRules: string | undefined;
}

/**
 * The user's rules a run's CLI does not load itself, told inline and read
 * anew on every call: the workspace's rules file and the CLI's user-level
 * one when it loads none, the workspace's file alone when it misses only
 * that, or the files the `@<path>` lines name when it reads them as raw
 * text. Empty when the CLI loads them all: it needs no words about them.
 */
export const buildMemoryPrompt = (input: RulesInput) => {
  const memory = path.join(input.projectDir, MEMORY_FILE);
  const setup = input.native?.setup ?? false;
  if (setup === false) {
    return inlineRules(
      input.userRules === undefined ? [memory] : [memory, input.userRules]
    );
  }
  if (setup.inline === "imports") {
    return inlineImports(setup.of);
  }
  return setup.inline === "rules" ? inlineRules([memory]) : "";
};
