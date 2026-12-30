import { afterEach, describe, expect, test } from "bun:test";

import { pinWorkDir, projectPathOr, workDir } from "./work-dir";

afterEach(() => {
  pinWorkDir();
});

describe("pinWorkDir", () => {
  test("a pinned directory wins over every candidate", () => {
    pinWorkDir("/home/bot/workspace");
    expect(workDir()).toBe("/home/bot/workspace");
    expect(projectPathOr("/home/agent/projects/site")).toBe(
      "/home/bot/workspace"
    );
    expect(projectPathOr("")).toBe("/home/bot/workspace");
  });

  test("a blank value counts as unset", () => {
    pinWorkDir("   ");
    expect(workDir()).toBeUndefined();
    expect(projectPathOr("/tmp/x")).toBe("/tmp/x");
  });
});
