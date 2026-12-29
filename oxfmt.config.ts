import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

export default defineConfig({
  ...ultracite,
  ignorePatterns: [
    ...(ultracite.ignorePatterns ?? []),
    // Skills are vendored from upstream repos and pinned by content hash in
    // skills-lock.json. Reformatting them would invalidate the hash on sync.
    "**/.agents/skills",
    "**/.claude/skills",
    // Vendored from dmmulroy/anti-slop. Ours to edit, but it keeps upstream
    // style. Matches the same exclusion in oxlint.config.ts.
    "tools/oxlint/anti-slop",
  ],
});
