---
name: bot-profile
description: Use only when the owner or an executor explicitly asks to change the bot's name, descriptions, avatar or persona (your name, the owner's name, your gender), or asks what the bot is called or why it does not work in groups.
---

# Bot profile

CLI: this file's path with `skills/bot-profile/SKILL.md` replaced by `scripts/profile-cli.ts`. Run `bun <that absolute path> <command>`:

```
show
set-name --name <text>
set-short-description --text <text>
set-description --text <text>
set-avatar --path <absolute .jpg>
remove-avatar
set-persona [--call-name <text>] [--owner-name <text>] [--gender <female|male>]
```

- Run setters only on an explicit request: changes are public and renames are rate-limited.
- To change your name, the owner's name or your gender, use `set-persona`; `--call-name` also renames the bot, so skip `set-name`.
- `--text ""` removes a description.
- For "what are you called" or group problems, run `show`. Group privacy and topic mode can only be set by the owner in BotFather.
