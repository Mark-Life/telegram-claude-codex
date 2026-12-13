import { REMINDERS_CLI } from "@workspace/agent";

import type { ReminderEntry } from "../db";

/** One reminder as a run reads it. */
export const describeReminderContext = (
  reminder: Pick<ReminderEntry, "dueAt" | "id" | "text" | "timezone">
) =>
  `#${reminder.id}: ${reminder.text}; due=${reminder.dueAt === undefined ? "none" : new Date(reminder.dueAt).toISOString()}; timezone=${reminder.timezone}`;

/** One ordinal of the last `/reminders` page; a missing reminder is done. */
export const reminderPageLine = (input: {
  id: number;
  index: number;
  reminder: Parameters<typeof describeReminderContext>[0] | undefined;
}) =>
  input.reminder === undefined
    ? `${input.index + 1} -> #${input.id} (already completed)`
    : `${input.index + 1} -> ${describeReminderContext(input.reminder)}`;

/**
 * The per-turn reminder block: the skill line on a reminder request, the
 * reminder this conversation is linked to, the last `/reminders` page, and
 * the CLI. Empty when none of the three applies.
 */
export const reminderBlock = (input: {
  intent: boolean;
  linked: Parameters<typeof describeReminderContext>[0] | undefined;
  page: string;
}) => {
  if (input.linked === undefined && input.page.length === 0 && !input.intent) {
    return "";
  }
  return [
    "[Private reminder context]",
    ...(input.intent ? ["Before acting, use your bot-reminders skill."] : []),
    ...(input.linked === undefined
      ? []
      : [
          `This conversation is linked to ${describeReminderContext(input.linked)}.`,
        ]),
    ...(input.page.length > 0
      ? [
          `The last visible /reminders page had this stable order:\n${input.page}`,
        ]
      : []),
    "Use stable ids and this CLI for any requested reminder operation:",
    `bun ${REMINDERS_CLI} <list|show|add|update|done> [args]`,
  ].join("\n");
};

/** A per-turn block, then the request it came with. */
export const withCurrentRequest = (block: string, request: string) =>
  block.length === 0 ? request : `${block}\n\n[Current request]\n${request}`;

/** A group run's request: the chat's memory, the message it answers, the request. */
export const groupRequest = (input: {
  current: string | undefined;
  memory: string;
  request: string;
}) =>
  `${input.memory}\n\n${input.current === undefined ? "" : `${input.current}\n`}[Current request]\n${input.request}`;

/** Work a parked run left behind, then the message that came after it. */
export const carriedPrompt = (input: { carried: string; prompt: string }) =>
  `${input.carried}\n\nThen handle the new message:\n\n${input.prompt}`;

/** The owner's answer to a plan, which asks for a revised plan. */
export const planFeedbackPrompt = (feedback: string) =>
  `Plan feedback from user: ${feedback}\n\nRevise the plan based on this feedback. Do not execute yet — present the updated plan.`;

/** A plan run in a new session. */
export const planExecutePrompt = (plan: string) =>
  `Execute the following plan. Do not re-enter plan mode.\n\n${plan}`;

/** A plan run in the session that wrote it. */
export const PLAN_APPROVED_PROMPT =
  "The plan has been approved. Proceed with execution. Do not re-enter plan mode.";
