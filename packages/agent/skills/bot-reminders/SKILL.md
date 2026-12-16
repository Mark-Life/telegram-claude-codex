---
name: bot-reminders
description: Use for "remind me", reminders, to-dos, what is planned for a day, or snoozing, editing or closing one inside a ⏰ topic. Repeating schedules belong to bot-tasks.
---

# Reminders

CLI: this file's path with `skills/bot-reminders/SKILL.md` replaced by `scripts/reminders-cli.ts`. Run `bun <that absolute path> <command>`:

| Need | Command |
| --- | --- |
| list | `list [--date today\|tomorrow\|YYYY-MM-DD] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--tz <IANA>]` |
| read one | `show --id N` |
| create | `add --text "…" [--at ISO] [--tz <IANA>]` |
| edit, snooze | `update --id N [--text "…"] [--at ISO\|none] [--tz <IANA>]` |
| close | `done --id N` |

- Resolve relative times from `date`. `--at` is ISO-8601 with offset: `2026-10-11T09:00:00+03:00`. Without `--tz` the owner's `/settings` zone applies.
- No `--at`: undated to-do, no notification. `--at none` turns a reminder into one.
- `--date` does not combine with `--from`/`--to`.
- Never guess an id. "This one" is the reminder the context links to, "the second one" comes from the last `/reminders` page in context; otherwise `list` first.
- A due reminder opens a `⏰ <text>` topic (or messages the owner privately) and repeats every 30 minutes until `done`. Write `--text` as the action ("Call John").
- Confirm in one line: text, time in the owner's zone, id.
