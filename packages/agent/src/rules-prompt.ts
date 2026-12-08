import path from "node:path";

import { WORKSPACE_SKILLS } from "./bot-skills";
import { inlineImports, inlineRules } from "./workspace-rules";

/** Name of the user's own rules file, at the root of the directory a run works in. */
export const MEMORY_FILE = "AGENTS.md";

/** The first words of the rules block, whichever form it takes. */
export const MEMORY_OPENER = "The user's standing rules live in ";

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
  /** The CLI lists the workspace's skills itself. */
  readonly skillsListed: boolean;
  /** The CLI's user-level rules file, told inline when it loads no rules. */
  readonly userRules: string | undefined;
}

/** Where the rules are: read by the CLI, told inline, or to be read. */
const whereRules = (input: {
  inline: string;
  memory: string;
  native: NativeRules["setup"];
  userRules: string | undefined;
}) => {
  if (input.native !== false) {
    if (input.inline.length === 0) {
      return `${MEMORY_OPENER}${input.memory} and in your CLI's own rules files, all of which your CLI loads by itself. Follow every rule in them.`;
    }
    return input.native.inline === "rules"
      ? `${MEMORY_OPENER}${input.memory}, which your CLI does not load by itself: its current text is below, after these lines; @<path> lines in it are already replaced by the file they name. Your CLI loads the user's other rules files itself. Follow every rule in them.`
      : `${MEMORY_OPENER}${input.memory} and in your CLI's own rules files. Your CLI loads those files by itself, but not the files their @<path> lines name: the text of each such file is below, after these lines. Follow every rule in them.`;
  }
  return input.inline.length === 0
    ? `${MEMORY_OPENER}${input.memory}. Read it before you act on the first message of a session, and follow every rule in it.`
    : `${MEMORY_OPENER}${input.memory}. Its current text is below, after these lines, with the user's global rules from ${input.userRules} when that file exists; @<path> lines in them are already replaced by the file they name. Follow every rule in them.`;
};

/** How a rule is kept: in the CLI's own memory, or written to the file. */
const keepRules = (native: boolean) =>
  native
    ? [
        "Never keep a rule the user asks you to remember only in the conversation, and never edit the bot's own code to store one.",
      ]
    : [
        "When the user asks you to remember something, or states a lasting preference, shortcut or convention, write it into that file yourself: append a short rule under a fitting heading, create the file if it is missing, and say in one sentence that you saved it.",
        "Never keep such a rule only in the conversation, and never edit the bot's own code to store one.",
      ];

/** Where the user's skills are and how to write one, unless the CLI lists them. */
const skillRules = (input: {
  memory: string;
  native: boolean;
  skills: string;
  skillsListed: boolean;
}) =>
  input.native
    ? [
        "The user's rules, memory and skills are their own: do not rewrite or delete one unless the user asks.",
      ]
    : [
        `When what is worth remembering is a multi-step workflow for one service (an API, a dashboard, a recurring report), write a skill instead: ${input.skills}/<slug>/SKILL.md, starting with YAML frontmatter of \`name\` and a \`description\`, then the steps.`,
        input.skillsListed
          ? `The \`description\` is what later runs see of the skill in their skills list, so it must say when to use it; add a line about the skill to ${input.memory} only if the user asks.`
          : `The \`description\` must say when to use the skill. Your skills list does not show the skills in ${input.skills}: add one line to ${input.memory} pointing at the new skill, and check that folder for a skill that fits before you start a task.`,
        `Before doing work a skill in ${input.skills} covers, read that skill first.`,
        "The rules and skills there are the user's own: do not rewrite or delete one unless the user asks.",
      ];

/** The rules text a run is told inline, read anew on every call. */
const inlineText = (input: {
  memory: string;
  setup: NativeRules["setup"];
  userRules: string | undefined;
}) => {
  if (input.setup === false) {
    return input.userRules === undefined
      ? ""
      : inlineRules([input.memory, input.userRules]);
  }
  if (input.setup.inline === "imports") {
    return inlineImports(input.setup.of);
  }
  return input.setup.inline === "rules" ? inlineRules([input.memory]) : "";
};

/**
 * Teach owner runs where the user's standing rules live and how to add one.
 *
 * A rule the user asks to be remembered is data, not code: it belongs in a file
 * in the user's own workspace that any later session reads, not in this prompt
 * — which would need a deploy, and a restart, to change. The path is absolute
 * because a run may `cd` anywhere before it gets there. With `userRules`, the
 * provider loads no rules file itself, so the workspace's file and the CLI's
 * own user-level one (`userRules`) are told inline, imports expanded
 * (`inlineRules`), read anew each time this block is built.
 *
 * A skill the run writes needs no line in the rules file when the provider
 * lists the workspace's skills itself, name and description: Claude through
 * the `workspace` plugin, Codex by its own discovery. pi, whose discovery is
 * off and which loads only the bot's skills by `--skill`, does not
 * (`skillsListed` false), so its runs still point at each skill from there
 * and look in the folder themselves.
 *
 * A full run whose CLI loads the user's own setup (`native`) is told only
 * what the CLI cannot know: the workspace's rules when it does not read
 * them, the files their `@<path>` lines name when it reads them as raw
 * text, and the guardrails of this bot. Where to keep a rule is the CLI's
 * own memory's to say, when it has one on; where skills go is the CLI's own.
 * With nothing native, the block is the locked-down CLI's, word for word.
 */
export const buildMemoryPrompt = (input: RulesInput) => {
  const memory = path.join(input.projectDir, MEMORY_FILE);
  const skills = path.join(input.projectDir, WORKSPACE_SKILLS);
  const setup = input.native?.setup ?? false;
  const inline = inlineText({ memory, setup, userRules: input.userRules });
  return [
    whereRules({ inline, memory, native: setup, userRules: input.userRules }),
    ...keepRules(input.native?.memory === true),
    ...skillRules({
      memory,
      native: setup !== false,
      skills,
      skillsListed: input.skillsListed,
    }),
  ]
    .join(" ")
    .concat(inline.length === 0 ? "" : `\n${inline}`);
};
