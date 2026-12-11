import { describe, expect, test } from "bun:test";

import { BOT_SKILLS, botSkillsFor } from "./bot-skills";
import { LIGHT_ACCESS, OWNER_ACCESS } from "./types";

const EXECUTOR = {
  ...OWNER_ACCESS,
  groupMemory: "none",
  workspaceMemory: "executor",
} as const;

describe("botSkillsFor", () => {
  test("the owner and an executor get every skill", () => {
    expect(botSkillsFor(OWNER_ACCESS)).toEqual(BOT_SKILLS);
    expect(botSkillsFor(EXECUTOR)).toEqual(BOT_SKILLS);
  });

  test("an executor group only sends into its chat", () => {
    const group = {
      ...EXECUTOR,
      adminScripts: false,
      externalTools: false,
      groupMemory: "current",
      telegramAccount: false,
    } as const;
    expect(botSkillsFor(group)).toEqual(["bot-send-file", "bot-send-voice"]);
  });

  test("a light run gets none", () => {
    expect(botSkillsFor(LIGHT_ACCESS)).toEqual([]);
  });
});
