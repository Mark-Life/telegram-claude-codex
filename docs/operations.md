# Operations

## What you are deploying

One long-running Bun process. It polls Telegram, so it needs no webhook or public port. The optional [HTTP API](http-api.md) listens on loopback only.

All state lives in `.data/` next to the code. It is git-ignored and is the only thing worth backing up.

| File | Holds |
| --- | --- |
| `.data/bot.db` | SQLite: settings, sessions, history, users, API keys, tasks, reminders |
| `.data/events.jsonl` | One JSON line per run, access change and API key change |
| `.data/runs.json` | Agent turns running now |
| `.data/scratch/<user id>` | Work directory for private runs that are not the owner's |
| `.data/groups/<chat id>` | A group's files, kept 7 days |
| `.data/backups/` | Nightly `bot.db` snapshots, if you install the timer |

`AGENTS.md` describes the code layout.

## The service unit

The bot runs as systemd **user** units, from `~/.config/systemd/user`, so it needs no root. `deploy/install.sh` fills in the paths, enables lingering and starts the bot.

| Flag                   | Does                                       |
| ---------------------- | ------------------------------------------ |
| `--with-backup`        | Adds the nightly snapshot (off by default) |
| `--dry-run`            | Prints the rendered units, writes nothing  |
| `--no-start`           | Installs without starting                  |
| `BUN_BIN=/path/to/bun` | Overrides the bun lookup                   |

Re-run it to upgrade. It saves a changed installed unit to `.bak` first.

**Lingering.** Without it, the bot stops when your last ssh session ends. If `install.sh` cannot enable it, an admin runs `sudo loginctl enable-linger <user>` once.

### Start and stop behaviour

Every start runs `bun install --frozen-lockfile`, so a `bun.lock` that does not match `package.json` stops the start. After three failed starts in two minutes, systemd stops trying.

`bun install` never removes the Claude Code and Codex versions that a bump replaced: about 0.7 GB each time. So after the install, `deploy/prune-old-providers.sh` deletes the versions of `@openai/codex*` and `@anthropic-ai/claude-agent-sdk*` that this clone holds and `bun.lock` no longer names.

- It deletes them from `node_modules/.bun` and from bun's cache. The files are hard links, so one side alone frees nothing. A second clone with the same old version still holds the space.
- Other projects keep working. One that needs a deleted version downloads it again on its next clean install.
- It deletes nothing if `bun.lock` is missing or incomplete, and a failure never blocks the start.
- Existing installs get it when you re-run `deploy/install.sh`. To run it by hand, stop the bot first.

On stop, the bot lets running turns finish for up to 30 minutes. The journal lists the turns still running once a minute. Background work stops and resumes after the next boot.

**Keep these unit settings.**

| Setting | Why |
| --- | --- |
| `TimeoutStopSec=32min` | Must stay above the 30-minute drain |
| `KillMode=mixed` | With the default `control-group`, systemd kills running sandboxed turns at once on stop |
| `OOMPolicy=continue` | By default, when the kernel kills one process for memory, systemd stops the whole bot. With `continue`, the bot stays up and only that run fails. If the bot itself is killed, systemd restarts it |
| `MemoryMax=75%` | Caps the bot and what runs beside it in its unit, so sshd and the host keep 25% of RAM (0.5 GB of 2 GB, 16 GB of 64 GB). At the cap the kernel kills one process, usually the biggest. Do not add `MemoryHigh`: without swap it freezes the bot too. Runs with full access have [their own limit](#processes-a-run-starts); without a systemd user manager they count here |

After you change the unit template, re-run `deploy/install.sh`, or update `~/.config/systemd/user/bot.service` and run `systemctl --user daemon-reload`. Check that `systemctl --user show -p KillMode bot` prints `KillMode=mixed`.

Installs from before the memory settings get them the same way: re-run `deploy/install.sh`. Check with `systemctl --user show -p OOMPolicy,MemoryMax bot`.

### Processes a run starts

Each run with full access gets its own systemd scope. When the run ends, on its own, by `/stop` or by a crash, everything it started ends too: MCP servers, browsers, `nohup` and `setsid` processes, a tmux server. Sandboxed runs end the same way inside their sandbox.

To keep a server running after the run, start it as its own unit:

```bash
systemd-run --user --unit=my-server -E PATH --working-directory="$PWD" bun run dev
```

- All bots of one account share a memory limit in `app-telegramagents.slice`. Together their runs may use all but about 6 GB of the server's memory before they slow down. At all but 4 GB, the kernel kills a large process and its run ends: the journal says `killed by the OOM killer`. On a small server the two limits are half and three quarters of the memory.
- After a crash, the next start stops the scopes this clone left. To stop them by hand, with every bot of the account stopped: `systemctl --user stop 'telegramagents-*.scope'`.
- A server reboot stops the scopes together with the bot, so running turns are cut and parked background work may not resume. Run `systemctl --user stop bot` first to let them finish.
- Without a systemd user manager (macOS, most containers), runs start as plain child processes, and what they detach keeps running. The start log says `Agent scopes: on` or `off`.

### Self-update

The owner or an executor can ask the bot to change its own code. It runs the checks, commits, pushes to the clone's tracking branch, then restarts itself. The deploy user needs an SSH key with push access to that branch. To roll back, run `git fetch && git reset --hard @{u}`.

On a fork, "update from upstream" merges `upstream/main`, runs the checks, pushes and restarts. Add the remote once by hand: `git remote add upstream <shared repo URL>`.

## Nightly database backup

`deploy/install.sh --with-backup` installs this for you. By hand:

```bash
cp deploy/bot-backup.service deploy/bot-backup.timer ~/.config/systemd/user/
nano ~/.config/systemd/user/bot-backup.service   # WorkingDirectory, ExecStart
systemctl --user daemon-reload
systemctl --user enable --now bot-backup.timer
systemctl --user list-timers bot-backup
```

`deploy/backup-bot-db.sh` writes `.data/backups/bot-YYYYMMDD.db.gz` and keeps 14 days (`BACKUP_KEEP_DAYS`). Run it any time with `systemctl --user start bot-backup`.

Cron equivalent:

```
20 3 * * * /home/bot/workspace/owner-telegram-bot/deploy/backup-bot-db.sh
```

**Restore.** Stop the bot. `gunzip` a snapshot over `.data/bot.db`, and delete `bot.db-wal` and `bot.db-shm` beside it. Start the bot.

**Telegram account.** When the account is logged in, the backup also saves `.data/telegram-account.db`. That file is a live login to the owner's account, so keep backups as private as `.env`. Restore it the same way, with the bot stopped.

## Operating it

```bash
systemctl --user status bot    # is it up
journalctl --user -u bot -f    # live logs
journalctl --user -u bot -S -1h  # the last hour
systemctl --user restart bot   # after an .env change
```

- An `.env` change needs a restart.
- If `API_PORT` is busy, the bot runs without the HTTP API and messages the owner. Free or change the port, then restart.
- A failed run shows the user one plain sentence. The details go to `journalctl`.

### Events log

`.data/events.jsonl` has one JSON object per run: who, where, which model, how long, how much. Judgment lines carry the question, the probability and the decision.

Set `OTEL_EXPORTER_OTLP_ENDPOINT` to send the same events and a trace per run to a backend.
