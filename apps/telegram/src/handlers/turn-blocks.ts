import type { ReminderEntry } from "../db";
import { promptCopy } from "../i18n";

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
    ? `${input.index + 1} -> #${input.id} ${promptCopy().reminders.done}`
    : `${input.index + 1} -> ${describeReminderContext(input.reminder)}`;

/**
 * The per-turn reminder block: the skill line on a reminder request, the
 * reminder this conversation is linked to and the last `/reminders` page.
 * The CLI's path is in the skill. Empty when none of the three applies.
 */
export const reminderBlock = (input: {
  intent: boolean;
  linked: Parameters<typeof describeReminderContext>[0] | undefined;
  page: string;
}) => {
  if (input.linked === undefined && input.page.length === 0 && !input.intent) {
    return "";
  }
  const copy = promptCopy().reminders;
  return [
    copy.header,
    ...(input.intent ? [copy.useSkill] : []),
    ...(input.linked === undefined
      ? []
      : [copy.linked(describeReminderContext(input.linked))]),
    ...(input.page.length > 0 ? [copy.page(input.page)] : []),
  ].join("\n");
};

/** A per-turn block, then the request it came with. */
export const withCurrentRequest = (block: string, request: string) =>
  block.length === 0
    ? request
    : `${block}\n\n${promptCopy().currentRequest}\n${request}`;

/** A group run's request: the chat's memory, the message it answers, the request. */
export const groupRequest = (input: {
  current: string | undefined;
  memory: string;
  request: string;
}) =>
  `${input.memory}\n\n${input.current === undefined ? "" : `${input.current}\n`}${promptCopy().currentRequest}\n${input.request}`;

/** Work a parked run left behind, then the message that came after it. */
export const carriedPrompt = (input: { carried: string; prompt: string }) =>
  `${input.carried}\n\n${promptCopy().carried}\n\n${input.prompt}`;

/** The owner's answer to a plan, which asks for a revised plan. */
export const planFeedbackPrompt = (feedback: string) =>
  promptCopy().plan.feedback(feedback);

/** A plan run in a new session. */
export const planExecutePrompt = (plan: string) =>
  promptCopy().plan.execute(plan);

/** A plan run in the session that wrote it. */
export const planApprovedPrompt = () => promptCopy().plan.approved;
