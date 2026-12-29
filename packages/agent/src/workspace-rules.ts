import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

/**
 * The user's rules files as text a run is told inline, for a provider whose
 * CLI loads no instruction file of its own in a bot run (Claude with
 * `settingSources: []`, pi with discovery off), or not this one (Claude
 * reads `AGENTS.md` only where it finds no `CLAUDE.md`). A line that is only
 * `@<path>` is replaced by that file, as Claude Code's own `CLAUDE.md`
 * imports are: absolute, `~/`, or relative to the file that names it.
 */

/** How deep imports nest: a file, its import, and that one's import. */
const MAX_DEPTH = 3;

/** All rules together, imports included, in characters. */
export const MAX_RULES_CHARS = 40_000;

const IMPORT_LINE = /^\s*@(?<target>\S+)\s*$/u;
const BLANK_LINES = /\n\s*\n/gu;

const readText = (file: string): string | undefined => {
  try {
    return readFileSync(file, "utf-8");
  } catch {
    return undefined;
  }
};

const realPath = (file: string) => {
  try {
    return realpathSync(file);
  } catch {
    return file;
  }
};

/** Where an import points, from the file that names it. */
const resolveImport = (target: string, from: string) => {
  if (target === "~" || target.startsWith("~/")) {
    return path.join(homedir(), target.slice(1));
  }
  return path.resolve(path.dirname(from), target);
};

/**
 * One file's text with its imports in place. `chain` is the files that led
 * here, so a file that imports itself, directly or not, stops there.
 */
const expandFile = (input: {
  chain: readonly string[];
  file: string;
  text: string;
}): string =>
  input.text
    .split("\n")
    .map((line) => {
      const target = IMPORT_LINE.exec(line)?.groups?.target;
      if (target === undefined) {
        return line;
      }
      const file = resolveImport(target, input.file);
      const real = realPath(file);
      if (input.chain.includes(real)) {
        return `(${file}: already included above)`;
      }
      if (input.chain.length >= MAX_DEPTH) {
        return `(${file}: not included, imports nest too deep)`;
      }
      const text = readText(file);
      if (text === undefined) {
        // Kept as written: it may be a handle, not a path.
        return `${line} (no file ${file})`;
      }
      const body = expandFile({ chain: [...input.chain, real], file, text });
      return `<file path="${file}">\n${body.trim()}\n</file>`;
    })
    .join("\n");

/** Sections as one paragraph, cut over `MAX_RULES_CHARS`. */
const asParagraph = (sections: readonly string[]) => {
  const all = sections.join("\n").replaceAll(BLANK_LINES, "\n");
  return all.length <= MAX_RULES_CHARS
    ? all
    : `${all.slice(0, MAX_RULES_CHARS)}\n(cut: the rules files are over ${MAX_RULES_CHARS} characters; read the rest from the files)`;
};

/**
 * Every rules file that exists, each in a `<rules>` section with its imports
 * expanded, as one paragraph: blank lines are dropped, so the block stays a
 * single paragraph of the prompt (`splitRunPrompt`). Over `MAX_RULES_CHARS`
 * the rest is cut with a note. Empty when no file exists. Read on every
 * call, so an edit shows on the next turn.
 */
export const inlineRules = (files: readonly string[]) => {
  const sections = files.flatMap((file) => {
    const text = readText(file);
    if (text === undefined) {
      return [];
    }
    const body = expandFile({ chain: [realPath(file)], file, text });
    return [`<rules file="${file}">\n${body.trim()}\n</rules>`];
  });
  return asParagraph(sections);
};

/** The files a rules file's `@<path>` lines name, as `inlineRules` reads them. */
const importLines = (file: string) =>
  (readText(file) ?? "").split("\n").flatMap((line) => {
    const target = IMPORT_LINE.exec(line)?.groups?.target;
    return target === undefined ? [] : [resolveImport(target, file)];
  });

/**
 * What a CLI that reads `files` as raw text (pi, Codex) misses of them: the
 * file each `@<path>` line names, with its own imports expanded, once each,
 * as one paragraph. Empty when no such line names a file that exists.
 */
export const inlineImports = (files: readonly string[]) => {
  const named = files.flatMap((file) =>
    importLines(file).map((imported) => ({
      file,
      imported,
      real: realPath(imported),
    }))
  );
  const sections = named
    .filter(
      (entry, index) =>
        named.findIndex((other) => other.real === entry.real) === index &&
        !files.map(realPath).includes(entry.real)
    )
    .flatMap(({ file, imported, real }) => {
      const text = readText(imported);
      if (text === undefined) {
        return [];
      }
      const chain = [realPath(file), real];
      const body = expandFile({ chain, file: imported, text });
      return [
        `<file path="${imported}" imported-by="${file}">\n${body.trim()}\n</file>`,
      ];
    });
  return asParagraph(sections);
};

/** How deep Claude follows `@` imports from a `CLAUDE.md`. */
const CLAUDE_IMPORT_DEPTH = 5;

/** An `@path` anywhere in a line, as Claude reads an import. */
const IMPORT_MENTION = /(?<=^|\s)@(?<target>[^\s`]+)/gmu;

/** The files a file imports, by real path; none when it cannot be read. */
const importsOf = (file: string) =>
  [...(readText(file) ?? "").matchAll(IMPORT_MENTION)].flatMap((match) => {
    const target = match.groups?.target;
    return target === undefined ? [] : [resolveImport(target, file)];
  });

/** The names Claude reads as a project's `CLAUDE.md`, per directory. */
const CLAUDE_NAMES = ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"];

/** The names Claude reads as `AGENTS.md` where a project has no `CLAUDE.md`. */
const AGENTS_NAMES = ["AGENTS.md", ".claude/AGENTS.md"];

/** `dir` and each directory above it, to the root. */
export const upFrom = (dir: string): readonly string[] => {
  const parent = path.dirname(dir);
  return parent === dir ? [dir] : [dir, ...upFrom(parent)];
};

/**
 * The project's own directories as Claude looks for its instruction files:
 * the run's and each above it, short of the home directory, which holds the
 * user's own (`~/.claude/CLAUDE.md`).
 */
const projectDirs = (projectDir: string) => {
  const dirs = upFrom(path.resolve(projectDir));
  const home = dirs.indexOf(homedir());
  return home === -1 ? dirs : dirs.slice(0, home);
};

/** Every `names` file in each of `dirs` that exists. */
const existing = (dirs: readonly string[], names: readonly string[]) =>
  dirs
    .flatMap((dir) => names.map((name) => path.join(dir, name)))
    .filter((file) => readText(file) !== undefined);

/**
 * Whether Claude reads `file` by itself in a run that reads the account's
 * settings. It loads the user's `CLAUDE.md` and each project `CLAUDE.md`
 * from the run's directory up, with their `@` imports, nested or not. A
 * project with no `CLAUDE.md` of its own gets its `AGENTS.md` files instead
 * (the CLI's default `instructionFiles`, `claude-md-or-agents-md`); one
 * that has a `CLAUDE.md` reads an `AGENTS.md` only when it is imported.
 */
export const claudeReaches = (input: {
  configDir: string;
  file: string;
  projectDir: string;
}) => {
  const wanted = realPath(input.file);
  const dirs = projectDirs(input.projectDir);
  const project = existing(dirs, CLAUDE_NAMES);
  const fallback = project.length === 0 ? existing(dirs, AGENTS_NAMES) : [];
  const seen = new Set<string>();
  let level = [
    ...existing([input.configDir], ["CLAUDE.md"]),
    ...existing(upFrom(path.resolve(input.projectDir)), CLAUDE_NAMES),
    ...fallback,
  ];
  for (
    let depth = 0;
    depth <= CLAUDE_IMPORT_DEPTH && level.length > 0;
    depth += 1
  ) {
    const fresh = level
      .map(realPath)
      .filter((real) => !seen.has(real) && readText(real) !== undefined);
    for (const real of fresh) {
      seen.add(real);
    }
    if (seen.has(wanted)) {
      return true;
    }
    level = fresh.flatMap(importsOf);
  }
  return false;
};
