import {
  addressRequest,
  buildFormatPrompt,
  buildJudgePrompt,
  buildTopicTitlePrompt,
  HELPER_INSTRUCTIONS,
  reminderIntentRequest,
  routeRequest,
  seedInput,
  SUMMARY_PROMPT,
  taskVerdictRequest,
} from "@workspace/agent/prompts";

import { stringsFor } from "../i18n";
import { AGENT, locate } from "./sources";
import type { DocBlock, DocSection, DocVariant } from "./types";
import { token } from "./vars";

const block = (input: {
  file: string;
  format?: DocBlock["format"];
  kind: string;
  needle: string;
  text: string;
  title: string;
}): DocBlock => ({
  format: input.format ?? "text",
  kind: input.kind,
  source: locate(input.file, input.needle),
  text: input.text,
  title: input.title,
});

const INSTRUCTIONS = block({
  file: `${AGENT}/types.ts`,
  kind: "helperInstructions",
  needle: "export const HELPER_INSTRUCTIONS",
  text: HELPER_INSTRUCTIONS,
  title: "Helper instructions",
});

const helper = (id: string, label: string, turn: DocBlock): DocVariant => ({
  id: `helpers-${id}`,
  label,
  parts: [
    {
      blocks: [INSTRUCTIONS],
      channel: "Instructions (replace the provider's own)",
    },
    { blocks: [turn], channel: "User turn" },
  ],
  when: [{ provider: "the owner's helper provider" }],
});

const MESSAGES = [
  { from: token("senderName"), text: token("messageText") },
  {
    from: token("ownerName"),
    text: `${token("callName")}, ${token("userMessage")}`,
  },
];

const JUDGE = `${AGENT}/codex-judge.ts`;

const JSON_INDENT = 2;

/** A Jev request, as each judge builds it. */
type JevRequest = ReturnType<
  | typeof addressRequest
  | typeof reminderIntentRequest
  | typeof routeRequest
  | typeof taskVerdictRequest
>;

const json = (value: JevRequest) => JSON.stringify(value, null, JSON_INDENT);

const jev = (
  id: string,
  label: string,
  kind: string,
  file: string,
  needle: string,
  value: JevRequest
): DocVariant => ({
  id: `jev-${id}`,
  label,
  parts: [
    {
      blocks: [
        block({
          file,
          format: "json",
          kind,
          needle,
          text: json(value),
          title: label,
        }),
      ],
      channel: "Request to TypeSafe (Jev): questions and state",
    },
  ],
  when: [{ model: "Jev" }],
});

const BUSINESS_SURFACE = {
  kind: "business",
  ownerName: token("ownerName"),
  peerName: token("peerName"),
} as const;

export const helperSection = (): DocSection => ({
  id: "helpers",
  intro:
    "One-turn passes the bot asks itself, on the owner's helper provider (`/settings`): the address judge's fallback, topic titles and the script-task format pass. Each turn gets the helper instructions in place of the provider's own, no tools, and none of the owner's workspace. Codex compaction asks the old session for a summary and seeds a new one with it.",
  title: "Helper turns",
  variants: [
    helper(
      "judge-group",
      "Address judge, group",
      block({
        file: JUDGE,
        kind: "judge",
        needle: "export const buildJudgePrompt",
        text: buildJudgePrompt({
          botName: token("callName"),
          messages: MESSAGES,
          surface: { kind: "group" },
          workingDirectory: "",
        }),
        title: "Address judge",
      })
    ),
    helper(
      "judge-business",
      "Address judge, business chat",
      block({
        file: JUDGE,
        kind: "judge",
        needle: "export const buildJudgePrompt",
        text: buildJudgePrompt({
          botName: token("callName"),
          messages: MESSAGES,
          surface: BUSINESS_SURFACE,
          workingDirectory: "",
        }),
        title: "Address judge",
      })
    ),
    helper("title", "Topic title", {
      ...block({
        file: `${AGENT}/codex-topic-title.ts`,
        kind: "title",
        needle: "export const buildTopicTitlePrompt",
        text: "",
        title: "Topic title",
      }),
      alts: (["ru", "en"] as const).map((language) => ({
        text: buildTopicTitlePrompt({
          content: token("userMessage"),
          language: stringsFor(language).promptLanguage,
        }),
        when: { language },
      })),
      text: buildTopicTitlePrompt({
        content: token("userMessage"),
        language: stringsFor("ru").promptLanguage,
      }),
    }),
    helper(
      "format",
      "Script task format pass",
      block({
        file: `${AGENT}/codex-format.ts`,
        kind: "format",
        needle: "export const buildFormatPrompt",
        text: buildFormatPrompt({
          result: token("scriptOutput"),
          title: token("taskTitle"),
          workingDirectory: "",
        }),
        title: "Format pass",
      })
    ),
    {
      id: "helpers-compact",
      label: "Codex compaction",
      parts: [
        {
          blocks: [
            block({
              file: `${AGENT}/codex-compact.ts`,
              kind: "compactSummary",
              needle: "export const SUMMARY_PROMPT",
              text: SUMMARY_PROMPT,
              title: "Summary request",
            }),
          ],
          channel: "Last turn of the old session",
        },
        {
          blocks: [
            block({
              file: `${AGENT}/codex-compact.ts`,
              kind: "compactSeed",
              needle: "export const seedInput",
              text: seedInput(token("taskResult")),
              title: "Seed",
            }),
          ],
          channel: "First turn of the new session",
        },
      ],
      when: [{ provider: "codex" }],
    },
  ],
});

export const jevSection = (): DocSection => ({
  id: "jev",
  intro:
    "Structured questions sent to TypeSafe's Jev model, not to the run's provider. Jev answers each question with a probability; code compares it to a threshold. The `questions` hold the text Jev reads; `state` holds the data it judges.",
  title: "Jev judgments",
  variants: [
    jev(
      "address-group",
      "Addressed to the bot? (group)",
      "jevAddress",
      `${AGENT}/address-judge.ts`,
      "export const addressRequest",
      addressRequest({
        botName: token("callName"),
        messages: MESSAGES,
        surface: { kind: "group" },
      })
    ),
    jev(
      "address-business",
      "Addressed to the bot? (business)",
      "jevAddress",
      `${AGENT}/address-judge.ts`,
      "export const addressRequest",
      addressRequest({
        botName: token("callName"),
        messages: MESSAGES,
        surface: BUSINESS_SURFACE,
      })
    ),
    jev(
      "reminder",
      "Asks for a reminder?",
      "jevReminder",
      `${AGENT}/reminder-intent.ts`,
      "export const reminderIntentRequest",
      reminderIntentRequest(token("userMessage"))
    ),
    jev(
      "verdict",
      "Task completed?",
      "jevVerdict",
      `${AGENT}/task-verdict.ts`,
      "export const taskVerdictRequest",
      taskVerdictRequest({
        answer: token("taskResult"),
        instruction: token("taskPrompt"),
        title: token("taskTitle"),
      })
    ),
    jev(
      "route",
      "Model router",
      "jevRoute",
      `${AGENT}/model-router.ts`,
      "export const routeRequest",
      routeRequest({ kind: "text", message: token("userMessage") })
    ),
  ],
});
