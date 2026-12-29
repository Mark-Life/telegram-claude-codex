import type { ReminderEntry } from "@workspace/db";
import { InlineKeyboard } from "grammy";

import { t } from "../i18n";
import { truncate } from "../telegram/format";

export const REMINDER_PAGE_SIZE = 10;
const ITEM_TEXT_LIMIT = 280;

/** `homeTz` is the home zone (`readHomeTz`): a reminder in it carries no zone label. */
export const formatDue = (reminder: ReminderEntry, homeTz: string) => {
  if (reminder.dueAt === undefined) {
    return t().reminders.noDue;
  }
  const local = new Intl.DateTimeFormat(t().dateLocale, {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    timeZone: reminder.timezone,
    year: "numeric",
  }).format(reminder.dueAt);
  const zone = reminder.timezone === homeTz ? "" : ` (${reminder.timezone})`;
  const overdue =
    reminder.dueAt < Date.now() ? ` · ${t().reminders.overdue}` : "";
  return `${local}${zone}${overdue}`;
};

export const reminderButtons = (id: number) =>
  new InlineKeyboard()
    .text(`✅ ${t().reminders.buttons.done}`, `remdone:${id}`)
    .text(`⏰ ${t().reminders.buttons.postpone}`, `rempostpone:${id}`);

/**
 * Every snooze a reminder offers. The buttons and the pattern that accepts a
 * press (`handlers/reminders.ts`) both read it, so the two cannot drift.
 */
export const SNOOZE_CHOICES = [
  { label: "min15", minutes: 15 },
  { label: "min30", minutes: 30 },
  { label: "hour1", minutes: 60 },
  { label: "hours4", minutes: 240 },
  { label: "hours8", minutes: 480 },
  { label: "day", minutes: 1440 },
] as const satisfies readonly {
  label: keyof ReturnType<typeof t>["reminders"]["snooze"];
  minutes: number;
}[];

const SNOOZE_COLUMNS = 2;

export const postponeButtons = (id: number) => {
  const copy = t().reminders.snooze;
  const buttons = [
    ...SNOOZE_CHOICES.map((choice) =>
      InlineKeyboard.text(
        copy[choice.label],
        `remsnooze:${choice.minutes}:${id}`
      )
    ),
    InlineKeyboard.text(copy.other, `remcustom:${id}`),
  ];
  return new InlineKeyboard([buttons]).toFlowed(SNOOZE_COLUMNS);
};

export const pageButtons = (input: { page: number; pages: number }) => {
  const keyboard = new InlineKeyboard();
  if (input.page > 0) {
    keyboard.text(`← ${t().reminders.back}`, `rempage:${input.page - 1}`);
  }
  if (input.page + 1 < input.pages) {
    keyboard.text(`${t().reminders.next} →`, `rempage:${input.page + 1}`);
  }
  return keyboard;
};

export const formatReminderPage = (input: {
  homeTz: string;
  page: number;
  reminders: readonly ReminderEntry[];
  total: number;
}) => {
  const pages = Math.max(1, Math.ceil(input.total / REMINDER_PAGE_SIZE));
  const copy = t().reminders.page;
  const heading = copy.heading(input.total);
  if (input.reminders.length === 0) {
    return `${heading}\n\n${input.total === 0 ? copy.empty : copy.emptyPage}`;
  }
  const items = input.reminders.map(
    (reminder, index) =>
      `${index + 1}. #${reminder.id} · ${formatDue(reminder, input.homeTz)}\n${truncate(reminder.text, ITEM_TEXT_LIMIT)}`
  );
  return `${heading}\n${copy.pageOf({ page: input.page + 1, pages })}\n\n${items.join("\n\n")}`;
};
