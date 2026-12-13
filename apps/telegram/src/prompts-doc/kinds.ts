import { OPENERS, WAKEUP_PROMPT } from "@workspace/agent/prompts";

import { AGENT, APP, locate } from "./sources";
import type { SourceRef } from "./types";

export interface Kind {
  readonly kind: string;
  readonly source: SourceRef;
  readonly title: string;
}

const kind = (
  id: string,
  title: string,
  file: string,
  needle: string
): Kind => ({ kind: id, source: locate(file, needle), title });

const RUN = `${AGENT}/run-prompt.ts`;
const BLOCKS = `${APP}/handlers/turn-blocks.ts`;

/** Every block a run prompt can hold, keyed by `OPENERS`' own keys. */
export const OPENER_KINDS = {
  account: kind(
    "account",
    "Telegram account",
    RUN,
    "const buildTelegramAccountPrompt"
  ),
  apiInput: kind("apiInput", "API input", RUN, "export const apiInputPrompt"),
  apiRun: kind("apiRun", "API run frame", RUN, "export const apiRunPrompt"),
  boundTask: kind(
    "boundTask",
    "Task frame",
    RUN,
    "export const boundTaskPrompt"
  ),
  fileSystem: kind(
    "fileSystem",
    "File delivery",
    RUN,
    "const buildFileSystemPrompt"
  ),
  groupMemory: kind(
    "groupMemory",
    "Group memory tools",
    RUN,
    "const buildGroupMemoryPrompt"
  ),
  identity: kind("identity", "Identity", RUN, "const buildIdentityPrompt"),
  memory: kind(
    "memory",
    "Rules and memory",
    `${AGENT}/rules-prompt.ts`,
    "export const buildMemoryPrompt"
  ),
  planMode: kind("planMode", "Plan mode", RUN, "const buildPlanModePrompt"),
  silentTask: kind(
    "silentTask",
    "Silent task",
    RUN,
    "export const silentTaskPrompt"
  ),
  skills: kind("skills", "Bot skills", RUN, "const buildSkillsPrompt"),
  taskWait: kind("taskWait", "Task wait", RUN, "export const taskWaitPrompt"),
} as const satisfies Record<keyof typeof OPENERS, Kind>;

export const KINDS = {
  ...OPENER_KINDS,
  burst: kind(
    "burst",
    "Forward burst",
    `${APP}/handlers/forward-burst.ts`,
    "export const burstPrompt"
  ),
  business: kind(
    "business",
    "Business reply",
    `${APP}/handlers/business-reply.ts`,
    "export const buildBusinessPrompt"
  ),
  carried: kind(
    "carried",
    "Carried work",
    BLOCKS,
    "export const carriedPrompt"
  ),
  continuation: kind(
    "continuation",
    "Restart continuation",
    `${AGENT}/claude-background.ts`,
    "export const continuationPrompt"
  ),
  currentMessage: kind(
    "currentMessage",
    "Current message line",
    `${APP}/access/group-log.ts`,
    "export const currentMessageLine"
  ),
  currentRequest: kind(
    "currentRequest",
    "Current request marker",
    BLOCKS,
    "export const withCurrentRequest"
  ),
  forwardHeader: kind(
    "forwardHeader",
    "Forward header",
    `${APP}/handlers/forward-burst.ts`,
    "export const forwardHeader"
  ),
  groupRequest: kind(
    "groupRequest",
    "Group request marker",
    BLOCKS,
    "export const groupRequest"
  ),
  groupText: kind(
    "groupText",
    "Group memory",
    `${APP}/access/group-log.ts`,
    "export const groupMemoryText"
  ),
  planApproved: kind(
    "planApproved",
    "Plan approved",
    BLOCKS,
    "export const PLAN_APPROVED_PROMPT"
  ),
  planExecute: kind(
    "planExecute",
    "Plan execute",
    BLOCKS,
    "export const planExecutePrompt"
  ),
  planFeedback: kind(
    "planFeedback",
    "Plan feedback",
    BLOCKS,
    "export const planFeedbackPrompt"
  ),
  reminders: kind(
    "reminders",
    "Reminder context",
    BLOCKS,
    "export const reminderBlock"
  ),
  replyContext: kind(
    "replyContext",
    "Replied message",
    `${APP}/handlers/helpers.ts`,
    "export const replyContextBlock"
  ),
  request: kind(
    "request",
    "User message",
    `${APP}/runs/start-run.ts`,
    "export const startPromptRun"
  ),
  upload: kind(
    "upload",
    "Attachment",
    `${APP}/handlers/uploads.ts`,
    "export const describeSavedUpload"
  ),
  voiceForward: kind(
    "voiceForward",
    "Voice transcript",
    `${APP}/handlers/forward-burst.ts`,
    "export const voiceForwardBody"
  ),
  wakeup: kind(
    "wakeup",
    "ScheduleWakeup rule",
    `${AGENT}/claude-options.ts`,
    "export const WAKEUP_PROMPT"
  ),
} as const satisfies Record<string, Kind>;

export type KindId = keyof typeof KINDS;

const isOpenerKey = (key: string): key is keyof typeof OPENERS =>
  Object.hasOwn(OPENERS, key);

/** The run block a paragraph is, by its first words. */
export const openerKind = (paragraph: string): Kind | undefined => {
  if (paragraph === WAKEUP_PROMPT) {
    return KINDS.wakeup;
  }
  const entry = Object.entries(OPENERS).find(([, opener]) =>
    paragraph.startsWith(opener)
  );
  return entry !== undefined && isOpenerKey(entry[0])
    ? OPENER_KINDS[entry[0]]
    : undefined;
};
