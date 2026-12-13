import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { buildDoc } from "./build";
import { renderDoc } from "./render";
import { REPO_ROOT } from "./sources";

const commit = Bun.spawnSync(["git", "rev-parse", "--short", "HEAD"], {
  cwd: REPO_ROOT,
})
  .stdout.toString()
  .trim();
const out = path.join(REPO_ROOT, ".prompts", "prompts.html");
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, renderDoc(buildDoc({ commit, now: new Date() })));
console.log(out);
