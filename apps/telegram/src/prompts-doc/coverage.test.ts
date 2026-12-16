import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { OPENERS } from "@workspace/agent/prompts";

import { buildDoc } from "./build";
import { KINDS } from "./kinds";
import { REPO_ROOT } from "./sources";

/** Names that build text a model reads, by the repo's naming. */
const BUILDER_NAME =
  /(?:Prompt|PROMPT|INSTRUCTIONS|Request|Block|OPENERS?)$|^build\w*(?:Prompt|Context)$/u;

/** Builders the page reaches through another export, which it renders. */
const RENDERED_THROUGH = new Map(
  Object.entries({
    COMPACT_SEED_OPENER: "seedInput",
    apiRunPrompt: "promptOf",
    buildGroupMemoryContext: "groupMemoryText",
    buildMemoryPrompt: "claudePrompt",
    buildPromptWithReplyContext: "replyContextBlock",
    buildRunPrompt: "claudePrompt",
    silentTaskPrompt: "freshPrompt",
    taskWaitPrompt: "freshPrompt",
  })
);

/** Matches of the naming that build no model text, or are not rendered yet. */
const NOT_RENDERED = new Map(
  Object.entries({
    claimRequest: "claims an API request row; no text",
    groupFilesPrompt:
      "group file blocks need Telegram downloads; each file reads as the Attachment block",
    inertPrompt: "escapes `/` and `@` in a turn; no text of its own",
    recentFilesRequest: "recent group files need Telegram downloads",
    runTaskPrompt: "runs a task fire; its text is freshPrompt",
    splitRunPrompt: "parses a stored prompt",
    startPromptRun: "starts a run",
    steerablePrompt: "streams a turn to Claude",
  })
);

const SOURCE_DIRS = [
  "packages/agent/src",
  "packages/agent/scripts",
  "apps/telegram/src",
];
const DOC_DIR = "apps/telegram/src/prompts-doc";

const sourceFiles = (dir: string): string[] =>
  readdirSync(path.join(REPO_ROOT, dir), {
    recursive: true,
    withFileTypes: true,
  }).flatMap((entry) =>
    entry.isFile() &&
    entry.name.endsWith(".ts") &&
    !entry.name.endsWith(".test.ts")
      ? [path.relative(REPO_ROOT, path.join(entry.parentPath, entry.name))]
      : []
  );

const builderExports = () =>
  SOURCE_DIRS.flatMap(sourceFiles)
    .filter((file) => !file.startsWith(DOC_DIR))
    .flatMap((file) =>
      [
        ...readFileSync(path.join(REPO_ROOT, file), "utf-8").matchAll(
          /^export const (?<name>\w+)/gmu
        ),
      ].flatMap((match) => {
        const name = match.groups?.name ?? "";
        return BUILDER_NAME.test(name) ? [{ file, name }] : [];
      })
    );

const docSource = sourceFiles(DOC_DIR)
  .map((file) => readFileSync(path.join(REPO_ROOT, file), "utf-8"))
  .join("\n");

const uses = (name: string) => new RegExp(`\\b${name}\\b`, "u").test(docSource);

describe("prompts doc", () => {
  const doc = buildDoc({ commit: "test", now: new Date(0) });
  const kinds = new Set(
    doc.sections.flatMap((section) =>
      section.variants.flatMap((variant) =>
        variant.parts.flatMap((part) => part.blocks.map((block) => block.kind))
      )
    )
  );

  test("renders every exported prompt builder", () => {
    const missing = builderExports().filter(
      ({ name }) =>
        !uses(name) &&
        !NOT_RENDERED.has(name) &&
        !uses(RENDERED_THROUGH.get(name) ?? name)
    );
    expect(missing).toEqual([]);
  });

  test("shows every run block opener", () => {
    expect(Object.keys(OPENERS.en).filter((key) => !kinds.has(key))).toEqual(
      []
    );
  });

  test("shows every block kind it labels", () => {
    expect(Object.keys(KINDS).filter((key) => !kinds.has(key))).toEqual([]);
  });
});
