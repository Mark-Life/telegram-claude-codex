---
name: bot-tasks
description: Use when the user wants something done on a schedule (every morning, weekly, hourly, a periodic digest or check) or asks to list, change, pause or delete a recurring task. Not for one-off reminders.
---

# Recurring tasks

CLI: this file's path with `skills/bot-tasks/SKILL.md` replaced by `scripts/tasks-cli.ts`. Run `bun <that absolute path> <command>`. Changes apply within a minute.

```
list
add    --title <t> --cron '<m h dom mon dow>' --tz <IANA zone> --type <prompt|script> --payload <text>
       [--project <dir>] [--chat <id>] [--thread <id>] [--raw] [--disabled]
       [--provider <codex|claude|pi>] [--model <luna|terra|sol|astra>] [--effort <low|medium|high|xhigh>]
       [--session <fresh|own|route>]
update --id <id> [--title <t>] [--cron <c>] [--tz <z>] [--type <prompt|script>] [--payload <p>] [--project <dir>]
       [--chat <id|none>] [--thread <id|none>] [--enabled <true|false>] [--raw <true|false>]
       [--provider <p|auto>] [--model <tier|auto>] [--effort <level|auto>]
       [--session <fresh|own|route>] [--reset-session]
delete --id <id>
```

- Pause with `update --enabled false`. `--chat none` makes a task silent; `--thread none` clears only the topic.
- Set `--provider`, `--model` or `--effort` only if the user asks; otherwise the writer's `/settings` defaults apply. `--model` is a tier (Sol is Opus on Claude). `auto` restores defaults.

## Type

**script** (prefer for deterministic fetches): the payload is an Executor program run with no model. Test the code with the Executor tools first.

- Executor v1: full 5-segment addresses `tools.<integration>.<owner>.<connection>.<tool>`; tools return `{ ok, data }`, so check `ok`; approvals are automatic.
- v2 (`EXECUTOR_MCP_URL` on `mcp.executor.sh`, or `EXECUTOR_VERSION=v2`): use the exact `path` and input from `search`/`describe`; tools return the body and throw on failure; an approval pauses the task, so stay read-only; plain JavaScript only, no type syntax.
- Output gets a cheap formatting pass unless `--raw`. Output exactly `__TASK_SKIP__` sends nothing.

**prompt** (only when judgment is needed; costs tokens): the payload runs as an agent prompt each fire. For `fresh`, make it self-contained. On Claude with full access a fire may wait on background work; do not ask it to schedule wake-ups.

## Session

- `fresh` (default): new conversation each fire.
- `own`: the task keeps one conversation; use to compare with earlier runs.
- `route`: runs in the `--chat`/`--thread` conversation, so replies continue it. Needs `--chat`: the requester's private chat or the work chat. Ignores `--provider`, `--model`, `--effort`, `--project`.
- `--reset-session` (alone, not with `--session`) starts a kept conversation over; in `route` it clears that chat.

**Gate**: a `script` with `own` or `route` runs each fire without a model and wakes it only when needed.

- `taskState` is predeclared (never declare it): the last kept state, `null` first.
- End with `return { state, prompt }`. `state` is JSON, at most 64 KiB (v2: including the script). `prompt` goes to the model, whose answer is the report. No `prompt`, `null` or `__TASK_SKIP__`: nothing happens.
- Adding a mode to a plain script turns its output into model instructions. Going back to `fresh` needs a `--payload` that works without `taskState`.

## Delivery

If the request does not say where results go, ask: which chat, or silent.

- This conversation: `--chat` and, if present, `--thread`, unchanged from your prompt's `Chat for bot-* skills:` line (it may be in the bot's language). If that line has no `--thread`, omit it.
- Requester's private chat: `--chat <id on your prompt's "User:" line>`. If it says the owner, use `"$ALLOWED_USER_ID"`.
- Owner's private chat: `--chat "$ALLOWED_USER_ID"`.
- Silent: no `--chat`. Only failures reach the owner; prompt tasks are already told how to report them.

Then tell the user the task id, schedule in words and where it reports.
