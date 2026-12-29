import { OPENERS } from "@workspace/agent/prompts";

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

const RUN = `${AGENT}/prompt-copy/run.ts`;
const BLOCKS = `${APP}/handlers/turn-blocks.ts`;

/** Every block a run prompt can hold, keyed by `OPENERS`' own keys. */
export const OPENER_KINDS = {
  account: kind("account", "Telegram account", RUN, "export const accountText"),
  apiInput: kind("apiInput", "API input", RUN, "export const apiInputText"),
  apiRun: kind("apiRun", "API run frame", RUN, "export const apiRunText"),
  boundTask: kind("boundTask", "Task frame", RUN, "export const boundTaskText"),
  executor: kind(
    "executor",
    "Executor first",
    RUN,
    "export const executorText"
  ),
  groupMemory: kind(
    "groupMemory",
    "Group memory tools",
    RUN,
    "export const groupMemoryText"
  ),
  identity: kind("identity", "Identity", RUN, "export const identityText"),
  ownerGroup: kind(
    "ownerGroup",
    "Owner's run in a group",
    RUN,
    "export const ownerGroupText"
  ),
  planMode: kind("planMode", "Plan mode", RUN, "export const planModeText"),
  routing: kind(
    "routing",
    "Owner, user and chat",
    RUN,
    "export const routingText"
  ),
  silentTask: kind(
    "silentTask",
    "Silent task",
    RUN,
    "export const silentTaskText"
  ),
  taskWait: kind("taskWait", "Task wait", RUN, "export const taskWaitText"),
  voiceAudio: kind(
    "voiceAudio",
    "Voice recording",
    RUN,
    "export const voiceAudioText"
  ),
} as const satisfies Record<keyof (typeof OPENERS)["en"], Kind>;

const MEMORY_KIND = kind(
  "memory",
  "Inlined rules",
  `${AGENT}/rules-prompt.ts`,
  "export const buildMemoryPrompt"
);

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
  chatPosts: kind(
    "chatPosts",
    "Posts the conversation missed",
    `${APP}/chat-posts.ts`,
    "export const chatPostsBlock"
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
  memory: MEMORY_KIND,
  planApproved: kind(
    "planApproved",
    "Plan approved",
    BLOCKS,
    "export const planApprovedPrompt"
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
} as const satisfies Record<string, Kind>;

export type KindId = keyof typeof KINDS;

const LANGUAGES = ["en", "ru"] as const;

const INLINE_RULES = ["<rules file=", "<file path="] as const;

const isOpenerKey = (key: string): key is keyof (typeof OPENERS)["en"] =>
  Object.hasOwn(OPENER_KINDS, key);

/** The run block a paragraph is, by its first words, in either language. */
export const openerKind = (paragraph: string): Kind | undefined => {
  if (INLINE_RULES.some((tag) => paragraph.startsWith(tag))) {
    return KINDS.memory;
  }
  const entry = LANGUAGES.flatMap((language) =>
    Object.entries(OPENERS[language])
  ).find(([, opener]) => paragraph.startsWith(opener));
  return entry !== undefined && isOpenerKey(entry[0])
    ? OPENER_KINDS[entry[0]]
    : undefined;
};
