import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { SourceRef } from "./types";

export const REPO_ROOT = fileURLToPath(
  new URL("../../../../", import.meta.url)
);

const lines = new Map<string, readonly string[]>();

const linesOf = (file: string) => {
  const cached = lines.get(file);
  if (cached !== undefined) {
    return cached;
  }
  const read = readFileSync(path.join(REPO_ROOT, file), "utf-8").split("\n");
  lines.set(file, read);
  return read;
};

/**
 * Where `needle` first appears in `file`, read now, so a moved builder moves
 * its label. A needle that is gone fails the build: the page would point
 * at nothing.
 */
export const locate = (file: string, needle: string): SourceRef => {
  const index = linesOf(file).findIndex((line) => line.includes(needle));
  if (index === -1) {
    throw new Error(`prompts-doc: "${needle}" not found in ${file}`);
  }
  return { file, line: index + 1 };
};

export const AGENT = "packages/agent/src";
export const APP = "apps/telegram/src";
