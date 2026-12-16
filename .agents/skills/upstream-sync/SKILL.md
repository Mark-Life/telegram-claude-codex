---
name: upstream-sync
description: Use only when the owner or an executor asks to take updates from the shared (upstream) version ("update from upstream", "pull updates"), or to check the last update.
---

# Merge upstream into this bot

The shared version is the `upstream` remote; your branch is `@{u}`. Run from the repo root: `git -C <this skill's folder> rev-parse --show-toplevel`. Read `AGENTS.md` first.

## Preconditions

If any fails, change nothing, say why, stop.

```bash
git status --porcelain          # prints nothing
git fetch
git log @{u}..HEAD --oneline    # prints nothing
git remote get-url upstream     # succeeds; never add it yourself
```

## Steps

1. Look:

   ```bash
   git fetch upstream
   git log --oneline HEAD..upstream/main
   git rev-parse HEAD              # pre-merge commit, keep it
   ```

   Empty log: say there is nothing to merge and stop.
2. `git merge --no-edit upstream/main`. Never rebase. On conflicts:
   - Keep the fork's deliberate changes, plus upstream's lines that do not clash.
   - `bun.lock`: `git checkout --theirs bun.lock`.
   - Same-named migration file on both sides: keep upstream's, delete the fork's.
   - Unsure: `git merge --abort`, report the files, stop.
3. Always, even after a clean merge: remove from `packages/db/src/migrations/local.ts` (entry and import) every migration name that `index.ts` in the same folder now lists; a duplicate fails the boot. Never edit `index.ts` or an upstream migration.
4. Follow the new upgrade guides, in name order:

   ```bash
   git diff --name-only --diff-filter=A <pre-merge commit> upstream/main -- .docs/upgrades
   ```

   Do each before-restart part now; a step marked for right before the restart runs between steps 10 and 11. A guide's conflict rules override step 2. A guide that says stop stops the sync. After-restart parts run later (see "Checking the last update").
5. `bun install`
6. If steps 2–5 changed anything: `git add -A`, then `git commit --no-edit` (merge still in progress) or `git commit -m "sync: fix up merge from upstream"` (merge already committed).
7. `bun install --frozen-lockfile` must pass.
8. `bun run typecheck`, `bun test`, `bun run check`. Any red: roll back, report, no restart. Do not fix upstream code.
9. `git push`. If it fails, say so and stop.
10. Snapshot the database; if it fails, report and stop:

    ```bash
    if systemctl --user cat bot-backup >/dev/null 2>&1; then
      systemctl --user start bot-backup
    else
      deploy/backup-bot-db.sh
    fi
    ```

11. Tell the user in one sentence, in their language: what changed (plain words, no hashes), that you are restarting, and what else is running (`.data/runs.json`, trusted only if its `pid` equals `systemctl --user show -p MainPID --value bot`). If a guide has an after-restart part, ask them to tell you "check the update" once you are back.
12. Restart detached, then finish your response:

    ```bash
    systemd-run --user --on-active=5s systemctl --user restart bot
    ```

## Checking the last update

Run the after-restart part of every guide the last merge added, then report in one sentence:

```bash
git diff --name-only --diff-filter=A "$(git log --merges -1 --format=%H)^1" HEAD -- .docs/upgrades
```

An empty list: nothing to check.

## Rollback

Before step 9:

```bash
git merge --abort               # still merging
git reset --hard @{u}           # already committed
```

After a restart that does not come back:

```bash
git reset --hard <pre-merge commit>
git push --force-with-lease
systemd-run --user --on-active=5s systemctl --user restart bot
```

Without the saved hash, use the first hash of `git log --merges -1 --format=%P`, never `HEAD^1`. Report what was rolled back and why.

## Rules

- Never merge upstream as a side effect of other work.
- Never push to `upstream` or edit `.env`.
- Never restart with a conflict open, a check red, uncommitted or unpushed changes.
- One restart per run.
