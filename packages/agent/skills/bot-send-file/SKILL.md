---
name: bot-send-file
description: Use only when the user explicitly asks you to send, share or download a file into their Telegram chat.
---

# Send a file

Helper: this file's path with `skills/bot-send-file/SKILL.md` replaced by `scripts/send-file-to-user.ts`.

```
bun <that absolute path> --path <absolute file path> --chat <id> [--thread <id>]
```

Copy `--chat` and, if present, `--thread` unchanged from your prompt's `Chat for bot-* skills:` line (it may be in the bot's language). If that line has no `--thread`, omit it.

Which file:

- Incoming attachment: the exact `absolute_path` from the attachment block (opened by `[Attachment]`, or its translation in the bot's language) in the current or replied message.
- A file you made: the exact path you created this turn.
- Otherwise ask the user to resend or reply to the file. Never search for or guess one.

The helper refuses secrets (`.env`, keys, bot data, provider logins) and any recipient but the owner, an executor or a group the owner raised. If it refuses or fails, say so. Never send another way or call the Telegram API directly.
