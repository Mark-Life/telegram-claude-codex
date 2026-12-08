import { describe, expect, test } from "bun:test";

import { deniedBotTools, deniesTool } from "./claude-denies";

const USER = "/home/u/.claude/settings.json";
const LOCAL = "/work/.claude/settings.local.json";

const file = (path: string, deny: readonly string[]) => ({
  path,
  text: JSON.stringify({ permissions: { deny } }),
});

describe("which deny rules take a tool away", () => {
  test("the bare name and the match-all specifier", () => {
    expect(deniesTool("ScheduleWakeup", "ScheduleWakeup")).toBe(true);
    expect(deniesTool(" SendMessage(*) ", "SendMessage")).toBe(true);
  });

  test("not a narrower rule, another tool or a prefix", () => {
    expect(deniesTool("Monitor(npm run dev)", "Monitor")).toBe(false);
    expect(deniesTool("Bash", "Monitor")).toBe(false);
    expect(deniesTool("SendMessageX", "SendMessage")).toBe(false);
    expect(deniesTool("mcp__x__SendMessage", "SendMessage")).toBe(false);
  });
});

describe("the relied-on tools the account's settings deny", () => {
  test("each with the file that denies it, in the bot's order", () => {
    expect(
      deniedBotTools([
        file(USER, ["Bash(rm:*)", "SendMessage", "ScheduleWakeup"]),
        file(LOCAL, ["ScheduleWakeup(*)"]),
      ])
    ).toEqual([
      { file: USER, tool: "ScheduleWakeup" },
      { file: LOCAL, tool: "ScheduleWakeup" },
      { file: USER, tool: "SendMessage" },
    ]);
  });

  test("nothing from files that deny nothing relied on", () => {
    expect(
      deniedBotTools([
        file(USER, ["Bash(curl:*)", "WebFetch", "Monitor(tail -f x)"]),
        { path: LOCAL, text: JSON.stringify({ permissions: {} }) },
        { path: "/work/.claude/settings.json", text: JSON.stringify({}) },
      ])
    ).toEqual([]);
  });

  test("nothing from a missing, broken or odd file", () => {
    expect(
      deniedBotTools([
        { path: USER, text: "" },
        { path: LOCAL, text: '{"permissions": {"deny": ["SendMessage"' },
        { path: "/a", text: JSON.stringify({ deny: ["SendMessage"] }) },
        { path: "/b", text: JSON.stringify({ permissions: { deny: "x" } }) },
        {
          path: "/c",
          text: JSON.stringify({ permissions: { allow: ["Workflow"] } }),
        },
      ])
    ).toEqual([]);
  });
});
