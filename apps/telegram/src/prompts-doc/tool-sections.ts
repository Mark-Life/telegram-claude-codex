import { readFileSync } from "node:fs";
import path from "node:path";

import {
  factTools,
  ownerZoneText,
  queryTool,
} from "@workspace/agent/group-memory-tools";
import {
  BOT_SKILLS,
  botSkillFile,
  botSkillsFor,
} from "@workspace/agent/prompts";
import type { RunAccess } from "@workspace/agent/types";

import { runAccessFor, scheduledAccessFor } from "../access/run-access";
import { ACCOUNT_INSTRUCTIONS, ACCOUNT_TOOLS } from "../account/mcp-tools";
import { APP, locate, REPO_ROOT } from "./sources";
import type { DocBlock, DocSection } from "./types";
import { FIXTURE_TIME, token } from "./vars";

interface Tool {
  readonly annotations?: object;
  readonly description: string;
  readonly inputSchema: object;
  readonly name: string;
}

const JSON_INDENT = 2;

const toolBlock = (file: string, tool: Tool): DocBlock => ({
  format: "text",
  kind: "tool",
  source: locate(file, `name: "${tool.name}"`),
  text: `${tool.description}\n\n\`\`\`json\n${JSON.stringify({ annotations: tool.annotations, inputSchema: tool.inputSchema }, null, JSON_INDENT)}\n\`\`\``,
  title: tool.name,
});

const ACCOUNT_FILE = `${APP}/account/mcp-tools.ts`;
const MEMORY_FILE = "packages/agent/scripts/lib/group-memory-tools.ts";
const ZONE = "Europe/Moscow";

export const toolSection = (): DocSection => ({
  id: "tools",
  intro:
    "MCP tools the bot serves itself, as each provider lists them (pi reaches the same servers through the bot's proxy). `telegram_account` is wired for runs that hold the owner's Telegram account and only while it is logged in; `group_memory` for group runs. Executor's tools come from the owner's Executor server and are not the bot's text. Schemas are shown indented; the model gets them as compact JSON, about a third fewer tokens.",
  title: "Tools",
  variants: [
    {
      id: "tools-account",
      label: "telegram_account",
      parts: [
        {
          blocks: [
            {
              format: "text",
              kind: "toolServer",
              source: locate(ACCOUNT_FILE, "export const ACCOUNT_INSTRUCTIONS"),
              text: ACCOUNT_INSTRUCTIONS,
              title: "Server instructions",
            },
          ],
          channel: "MCP server instructions",
        },
        {
          blocks: ACCOUNT_TOOLS.map((tool) => toolBlock(ACCOUNT_FILE, tool)),
          channel: "Tool list",
        },
      ],
      when: [
        {
          runs: "owner and executor private chats, their tasks and API runs, while the account is logged in",
        },
      ],
    },
    {
      id: "tools-memory",
      label: "group_memory",
      parts: [
        {
          blocks: [
            queryTool(ownerZoneText(ZONE, new Date(FIXTURE_TIME))),
            ...factTools,
          ].map((tool) => {
            const built = toolBlock(MEMORY_FILE, tool);
            return {
              ...built,
              text: built.text.replaceAll(ZONE, token("timeZone")),
            };
          }),
          channel: "Tool list",
        },
      ],
      when: [{ runs: "group runs" }],
    },
  ],
});

/** A skill's `description` line: what every harness lists. */
const descriptionOf = (file: string) =>
  /^description:\s*(?<text>.+)$/mu.exec(readFileSync(file, "utf-8"))?.groups
    ?.text ?? "";

const LINKED = new Set(["self-update", "upstream-sync"]);

const listedAs = (skill: string) =>
  `Claude: \`bot:${skill}\` · Codex: \`${LINKED.has(skill) ? skill : `bot:${skill}`}\` · pi: \`${skill}\``;

const skillBlocks = (access: RunAccess): DocBlock[] =>
  botSkillsFor(access).map((skill) => {
    const file = path.relative(REPO_ROOT, botSkillFile(skill));
    return {
      format: "text",
      kind: "skill",
      source: locate(file, "description:"),
      text: `${listedAs(skill)}\n\n${descriptionOf(botSkillFile(skill))}`,
      title: skill,
    };
  });

const OFFERS = [
  {
    access: runAccessFor({ surface: "private", tier: "owner" }).agent,
    label: "Owner or executor, private chat",
  },
  {
    access: runAccessFor({ surface: "workspace", tier: "owner" }).agent,
    label: "Workspace forum, or a task without the account",
  },
  {
    access: scheduledAccessFor({
      author: "owner",
      holdsAccount: true,
      writer: "owner",
    }),
    label: "Task holding the account",
  },
  {
    access: runAccessFor({
      groupAccess: "executor",
      surface: "group",
      tier: "owner",
    }).agent,
    label: "Group raised to executor",
  },
  {
    access: runAccessFor({
      groupAccess: "owner",
      surface: "group",
      tier: "owner",
    }).agent,
    label: "Owner, group raised to owner",
  },
] as const;

export const skillSection = (): DocSection => ({
  id: "skills",
  intro: `The bot's own skills (${BOT_SKILLS.length}), chosen by \`botSkillsFor\`: the harness lists each by name and \`description\`, and the run opens \`SKILL.md\` when it needs the steps. Member, guest and plain group runs get none. The user's own workspace skills are listed by Claude and Codex natively and are not shown.`,
  title: "Skills",
  variants: OFFERS.map((offer, index) => ({
    id: `skills-${index + 1}`,
    label: offer.label,
    parts: [{ blocks: skillBlocks(offer.access), channel: "Skills list" }],
    when: [{ skills: String(botSkillsFor(offer.access).length) }],
  })),
});
