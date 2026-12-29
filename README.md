# Owner Telegram Bot

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A private Telegram bot that runs [Codex](https://developers.openai.com/codex), [Claude Code](https://code.claude.com) or [pi](https://pi.dev) on your own server. You write to it in Telegram, the agent works in one directory on the machine, and the answer comes back to the chat.

- **One owner.** The user in `ALLOWED_USER_ID` gets full access. Other people get only what their tier allows, inside a sandbox.
- **One process.** Bun polls Telegram, so there is no webhook and no public port. Each run starts a `codex`, `claude` or `pi` child process.
- **One data directory.** SQLite, logs and backups live in `.data/`. Back up only that.

It also handles voice messages, forum topics, recurring tasks, reminders, group chats, and acting as your own Telegram account. See [docs/usage.md](docs/usage.md).

## Requirements

- A Linux server with systemd
- [Bun](https://bun.sh) 1.4+, Node 24+ and git
- At least one agent CLI, logged in as the service account: `codex`, `claude`, or `pi` 1.10.x
- `sudo apt install bubblewrap socat sqlite3`, for the sandbox and backups
- A bot token from [@BotFather](https://t.me/BotFather), and your numeric Telegram user id
- Optional: a [Groq](https://console.groq.com) key for voice messages, or [another engine](#voice-transcription). Without one the bot works and answers a voice note with a notice that voice is off

## Deploy

1. In [@BotFather](https://t.me/BotFather), send `/newbot` to get `BOT_TOKEN`. Then send `/setprivacy` and choose **Disable**, so the bot can read group messages.
2. Clone it under its own account. The bot works in `WORK_DIR` and can edit its own code there.

   ```bash
   sudo adduser --disabled-password --gecos "" bot
   sudo -iu bot
   mkdir -p ~/workspace
   git clone https://github.com/Mark-Life/telegram-claude-codex ~/workspace/owner-telegram-bot
   cd ~/workspace/owner-telegram-bot
   bun install
   cp .env.example .env
   ```

3. Set the required values in `.env`. Put each comment on its own line, because systemd reads a trailing `# ...` as part of the value. Optional variables are in [docs/configuration.md](docs/configuration.md).

   ```bash
   BOT_TOKEN=123456:ABC...
   ALLOWED_USER_ID=123456789
   WORK_DIR=/home/bot/workspace
   # Optional: voice messages. Leave it out and voice is off.
   GROQ_API_KEY=gsk_...
   ```

4. Log in to an agent as `bot`: `codex login` or `claude auth login`. To set up pi, see [docs/providers.md](docs/providers.md#set-up-pi). You can also connect Codex later from the chat with `/login`.
5. Run it once by hand: `bun run apps/telegram/src/index.ts`. It prints `Bot started` and sends you a message.
6. Install it as a service:

   ```bash
   deploy/install.sh --with-backup
   journalctl --user -u bot -f
   ```

   This installs systemd user units, so it needs no root. It turns on lingering and adds a nightly backup. See [docs/operations.md](docs/operations.md).

The bot speaks English by default. To switch to Russian, use `/settings`.

## Optional

| Feature | How |
| --- | --- |
| Parallel conversations | A forum supergroup with the bot as admin, then `/setworkspace`. See [docs/access.md](docs/access.md) |
| Other people | `/grant <id> <executor\|member>`, `/users` |
| Gmail, Notion, GitHub and more | [Executor](https://executor.sh): `EXECUTOR_MCP_URL` (`https://mcp.executor.sh/org/<org>/mcp`), `EXECUTOR_API_KEY` (`exp_…`) |
| Voice messages without Groq | See [Voice transcription](#voice-transcription) |
| Voice replies | `ELEVENLABS_API_KEY` |
| Automatic model routing, smarter group replies | `TYPESAFE_API_KEY` |
| Act as your Telegram account | `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, then `/login`. See [docs/telegram-account.md](docs/telegram-account.md) |
| HTTP API | `API_ENABLED=true`, a reverse proxy with HTTPS, keys from `/apikeys`. See [docs/http-api.md](docs/http-api.md) |

## Voice transcription

Groq turns voice notes into text by default. To use another engine, set its variables in `.env`, restart the bot, then pick it in `/settings` → Bot settings → Voice transcription. Keep `GROQ_API_KEY` too: the bot falls back to Groq when the picked engine fails.

| Engine | What it needs | Where the audio goes |
| --- | --- | --- |
| Groq | `GROQ_API_KEY` | Groq |
| Own server | `TRANSCRIBE_URL`, `TRANSCRIBE_MODEL`, and `TRANSCRIBE_API_KEY` if the server wants one | that server |
| Cloudflare | `TRANSCRIBE_CLOUDFLARE_ACCOUNT_ID`, `TRANSCRIBE_CLOUDFLARE_TOKEN` | Cloudflare |
| Telegram Premium | your [Telegram account](docs/telegram-account.md), logged in and with Premium | Telegram |
| ChatGPT (Codex) | a Codex login that has GPT-6.3 Astra with audio; it uses your ChatGPT plan's limits | OpenAI |
| Hex | the `hex` command on the bot's machine, see [Hex](#hex) | nowhere |

An agent on GPT-6.3 Astra also gets the recording itself, unless Hex is picked. See [Models that hear voice notes](docs/usage.md#models-that-hear-voice-notes).

### Own server

Any server with OpenAI's `POST /audio/transcriptions` works, in a cloud or on your machine:

| Server          | `TRANSCRIBE_URL`                      |
| --------------- | ------------------------------------- |
| OpenAI          | `https://api.openai.com/v1`           |
| OpenRouter      | `https://openrouter.ai/api/v1`        |
| Mistral         | `https://api.mistral.ai/v1`           |
| Together        | `https://api.together.xyz/v1`         |
| DeepInfra       | `https://api.deepinfra.com/v1/openai` |
| On this machine | `http://127.0.0.1:<port>/v1`          |

One local server can serve several bots. It must accept OGG/Opus, the format Telegram records. For example, with [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (slow without a GPU):

```bash
whisper-server -m ggml-large-v3-turbo-q5_0.bin -l auto --convert \
  --host 127.0.0.1 --port 8080 --inference-path /v1/audio/transcriptions
```

### Hex

[Hex](https://github.com/anomalyco/hex) is a dictation app for Mac, Windows and Linux with a command line. It needs no key and no GPU. With Parakeet v3, a minute of audio takes about 5 s on 16 server cores and 7–8 s on 4, with 1.4 GB of RAM.

1. Install it. On a Mac: `brew install --cask anomalyco/tap/hex`. On Debian or Ubuntu: the `.deb` from its [releases](https://github.com/anomalyco/hex/releases).
2. As the user that runs the bot, install the model (about 740 MB): `hex model install parakeet_v3`.
3. Check it: `hex transcribe some.ogg --model parakeet_v3 --json`.
4. Pick Hex in `/settings`. If it is not ready there, set `HEX_BIN` to the full path of `hex` and restart the bot. `HEX_MODEL` picks another model.

## Operating

```bash
systemctl --user status bot
journalctl --user -u bot -f
systemctl --user restart bot   # after an .env change
```

The user sees one plain sentence when a run fails. The details go to the journal, and every run is also logged in `.data/events.jsonl`. To update, pull and restart, or ask the bot to update itself. The owner or an executor can ask.

## Development

```bash
bunx turbo dev --filter=telegram
bun run typecheck
bun run check   # bun run fix to auto-fix
bun test
bun run prompts:html               # every prompt the bot sends, as one HTML page
```

`bun run prompts:html` writes `.prompts/prompts.html` and prints its path: every text a model can receive, per run kind, provider and setting, with editable placeholder values. Open it in a browser.

Every check must pass before a commit. The code layout is in `AGENTS.md`.

## Docs

|  |  |
| --- | --- |
| [usage.md](docs/usage.md) | commands, model routing, `/settings`, tasks |
| [configuration.md](docs/configuration.md) | every environment variable |
| [providers.md](docs/providers.md) | Codex, Claude Code and pi |
| [access.md](docs/access.md) | tiers, groups, sandbox, forum workspace |
| [telegram-account.md](docs/telegram-account.md) | acting as your Telegram account |
| [http-api.md](docs/http-api.md) | keys, endpoints, limits |
| [operations.md](docs/operations.md) | `.data/`, service unit, backups, logs |

## License

[MIT](LICENSE)
