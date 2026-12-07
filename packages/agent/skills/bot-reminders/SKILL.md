---
name: bot-reminders
description: Use when the user says remind me, reminder, to-do, asks what is planned for a day, or writes inside a ⏰ reminder topic to snooze, edit or close it. Covers the reminders CLI for one-off reminders and undated to-dos, and how to pick the right id. Repeating schedules belong to the bot-tasks skill.
---

# Reminders

The CLI's path is this file's path with `skills/bot-reminders/SKILL.md` replaced by `scripts/reminders-cli.ts`. Call it by that absolute path: `bun <absolute path to reminders-cli.ts> <command> [args]`.

| Need | Command |
| --- | --- |
| list | `list [--date today\|tomorrow\|YYYY-MM-DD] [--from D --to D] [--tz Z]` |
| read one | `show --id N` |
| create | `add --text "…" [--at ISO] [--tz Z]` |
| edit, snooze | `update --id N [--text "…"] [--at ISO\|none] [--tz Z]` |
| close | `done --id N` |

## Rules

- Resolve relative times yourself from `date`. `--at` must be ISO-8601 with an offset: `2026-10-11T09:00:00+03:00`. Omit `--tz` to use the owner's zone from `/settings`.
- No `--at` makes an undated to-do with no notification; `--at none` turns a reminder into one.
- Act only on stable ids. "This one" means the reminder the context links to; "the second one" maps through the last `/reminders` page in the context. Otherwise run `list` first. Never guess an id.
- When due, the bot opens a `⏰ <text>` topic in the work chat (with no work chat, it writes to the owner's private chat) and repeats it every 30 minutes until `done`. Write `--text` as the action itself ("Call John"), not "remind me to…".
- Snooze = `update --at`. "Done" in a reminder topic = `done`.
- Confirm in one line: text, time in the owner's zone, id.
