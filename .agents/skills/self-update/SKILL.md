---
name: self-update
description: Use when changing the bot's own code — the owner or an executor asks to update yourself, fix how you reply, add a command or roll back.
---

# Updating the bot you run inside

A restart ends your process, and this server holds the only copy of your work until you push. Follow the order.

## Where

The repo root is `git -C <this skill's folder> rev-parse --show-toplevel`; `$WORK_DIR` holds the user's files. Run commands from the repo root. Read `AGENTS.md` and the `.docs/architecture/` notes for areas you change.

- `apps/telegram/src/handlers/`: commands and features. Copy is in `apps/telegram/src/i18n/`: add every string to `ru/` and `en/`.
- `apps/telegram/src/telegram/`: reply rendering and streaming.
- `apps/telegram/src/access/`: permissions.
- `packages/agent/`: runs and providers.

## Before coding

Use the cheapest option that works:

1. `$WORK_DIR/AGENTS.md` (rule) or `$WORK_DIR/.agents/skills/<slug>/SKILL.md` (workflow): no restart.
2. An existing setting.
3. Code.

Upstream-owned, never edit: migrations you did not write here, `packages/db/src/migrations/index.ts`, `apps/telegram/src/access/*`, `deploy/*`, `packages/env`. If a change needs one, say it must come from the shared version, and stop.

Your own migration: new file `packages/db/src/migrations/steps/<YYYYMMDD-slug>.ts`, listed in `packages/db/src/migrations/local.ts`. Additive only (new tables or nullable columns, on upstream tables or your feature's): rollback keeps the database.

## Steps

1. Edit.
2. Run `bun run typecheck`, `bun test`, `bun run check`. If any stays red, report and stop.
3. `git add` your paths and commit. Never stop at a commit.
4. In the same run, `git push` (the tracking branch; never name a remote or branch), before the restart is scheduled. If it fails, say so and stop.
5. Check what is running:

   ```bash
   cat .data/runs.json
   systemctl --user show -p MainPID --value bot
   ```

   `runs.json` lists unfinished agent turns (yours too); trust it only if its `pid` equals `MainPID`. If missing, unreadable or stale, say you do not know what is running. Tell the user in one sentence that you are restarting and what else is running. Do not wait for those runs.
6. Restart detached, then finish your response:

   ```bash
   systemd-run --user --on-active=5s systemctl --user restart bot
   ```

   The bot lets running turns finish (up to 30 minutes), exits, and announces it is back.

## No comeback

A bot that crashes on boot stops after 3 tries. If the user reports silence:

```bash
cd <the repo>
git fetch
git reset --hard @{u}
systemd-run --user --on-active=5s systemctl --user restart bot
```

`@{u}` is the last pushed state. If the pushed change is the broken one, revert it, run the checks, push, restart. Report what was rolled back and why.

## Rules

- Never restart with a check red, uncommitted changes or unpushed commits.
- One restart per run, one change per restart.
- Never widen access unless the person you work for asks in the same message.
- Never read, print or commit `.env`.
