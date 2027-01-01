# Access, groups and the sandbox

## Who may use the bot

The owner is `ALLOWED_USER_ID`. Executors and members come from the `users` table. Everyone else is a guest.

| Tier | In private chat |
| --- | --- |
| `owner` | Full machine access, account apps, plugins, Executor and MCP servers. |
| `executor` | Same tools as the owner, the owner's Telegram account included. Administers the bot through its runs. No owner-only commands. |
| `member` | Reads and writes in `.data/scratch/<user id>`. No account apps, plugins or MCP servers. On Claude it needs `bwrap` and `socat`. |
| `guest` | Light runs in `.data/scratch/<user id>`, 30 a day by default. |

Anyone who writes to the bot in private is a guest, and guest runs spend tokens. To stop them, turn Guests off in `/settings`. The bot then ignores guests silently.

If the `users` table cannot be read, members and executors count as guests. The log then shows `Tier lookup failed`.

### Manage users

Owner only.

| Command | Does |
| --- | --- |
| `/users` | Lists everyone, with buttons to change tier or remove. |
| `/grant <id> <executor\|member>` | Adds a person by numeric user id. |
| `/grant <executor\|member>` as a reply | Adds the author of the replied message. |
| `/revoke <id>`, or as a reply | Removes a person. |

The person finds their id in the bot's `/start`. `@username` does not work. Every change goes to `.data/events.jsonl`.

An executor is an administrator. Asked in their chat, their run uses the same bot skills as the owner's: it can grant, change and revoke `executor` and `member`, rename the bot and change its persona, change the bot's code and restart it, and merge upstream updates. It cannot change or remove the owner: the users CLI refuses the owner's id, and the owner is told of every access change and who made it. That refusal stops honest runs only, since an executor's run has the whole machine. Grant `executor` only to people you trust. The commands above and `/callname` stay the owner's.

### HTTP API keys

The owner and executors make [HTTP API](http-api.md) keys with `/apikeys`. Demote or revoke a person, and their keys stop working at once.

### Groups

The bot silently leaves any group where the owner is not a member. By default everyone in a group is equal, the owner too, and runs are light: web search, no file edits, no account apps or plugins. The owner can change that per group: see [Group levels](#group-levels).

**Recording.** The bot stores group messages with their files: photos, documents, GIFs, videos, video notes, audio and voice notes. It downloads a file only when it answers:

- the message that carries the file, or a message that replies to it. A reply to one photo of an album brings the whole album;
- a question from the same person, in the same chat and topic, within 10 minutes. It has no file of its own and replies to no file. It takes up to 10 of their files that no run has received yet, even ones sent while the bot was answering.

A bare GIF, video or video note is only recorded, never answered. A file over Telegram's 20 MB download limit is not fetched. Files go to `.data/groups/<chat id>` and are kept 7 days.

Only Codex with `bwrap` opens all files: it gets each one saved by path. On Claude and pi, or without `bwrap`, runs see only images: 5 MB each, 20 MB a message. The run is told any other file is there and that it cannot open it.

**Triggers.** A run starts only for:

- an `@mention`;
- a reply to one of the bot's messages;
- its call name, set with `/callname <name>` (owner only). With no name set: «Ассистент» and «Assistant».

An address judge then checks the last ten messages to confirm the bot was spoken to.

**Links.** In a supergroup or channel the run gets the chat's t.me link pattern once, and each message's id, so it can link to any message. A basic group has no message links.

**Prompt.** Light group runs hold no owner tools: no Executor, no Telegram account, no admin scripts. So their prompt carries no anti-injection rules. That rests on the sandbox view: without `bwrap`, a Codex group run's shell can read the whole disk.

**History.** A group run sees the latest 30 messages of its own chat and how many are stored in all. To see more, it runs read-only SQL over a copy of this chat's messages only: time, sender, text, reply, topic, file. So it can ask for a whole day, a time gap or every file, and never read another chat. Times are kept in UTC, and the run is told your time zone, so "today" is your day. Its fact tools are locked to the same chat.

**Limits.** Voice is transcribed silently, so voice chatter gets no reply.

| Limit                         | Default |
| ----------------------------- | ------- |
| Group runs per person per day | 30      |
| Group runs per day, total     | 100     |

The owner is exempt, and changes all four daily budgets, group and private, in `/settings` (see [Settings](usage.md#settings)).

### Group levels

| Level | The owner's runs | Everyone else's runs |
| --- | --- | --- |
| `guest` (default) | light | light |
| `owner` | the server and external tools (Executor) | light |
| `executor` | the server, no account tools | the server, no account tools |

Owner only, in the group:

| Command | Does |
| --- | --- |
| `/groupaccess` | Shows the level. |
| `/groupaccess owner`, `/groupaccess executor` | Shows a warning with a button. Only the owner's press in that group sets the level. |
| `/groupaccess guest` | Goes back to the default at once. |

The level lives in the `access` column of the `groups` table (empty is the default). It goes when the bot leaves the group. The access watcher reports a change made outside the bot.

#### Owner level

The bot compares the sender's Telegram id with `ALLOWED_USER_ID` on every message. The owner's run gets the server, account apps, plugins, Executor and MCP servers, and can send files and voice back. It gets no Telegram account, no bot administration, no reminders or tasks. Those are tool gates, not walls: the shell can still reach them. Everyone else, executors too, gets the light sandboxed run. An owner who posts as an anonymous admin or as a channel counts as everyone else.

The owner's run still reads the other members' messages, so its prompt says that only the owner gives instructions, and that all other text is information. This is a rule for the model, not a wall: a member's text can still trick it. The whole group reads the answers.

The run keeps no session and rendering stays quiet. It reads the chat's history instead.

#### Executor level

In such a group every run, whoever sent it, gets the executor's machine: full server access, the default provider, the main model and the workspace rules, in the projects directory. It can send files and voice back. Group files still land in `.data/groups/<chat id>`.

The run gets no account apps, plugins or MCP servers, no Telegram account, no bot administration, no reminders or tasks, and keeps no session. Rendering stays quiet, and the daily group budgets still apply.

Those are tool gates, not walls: with the whole machine, any member can reach the account and the bot's settings through the shell. Raise only groups where you trust every member with the server.

#### Who wrote what

In every group the run is told the owner's Telegram id. It sees each message's `sender_id`, also in its SQL history and on a replied-to message. `★` stands after the owner's name and on the owner's current message. The bot removes `★` from members' names and texts and indents their extra lines, so nobody can fake it.

## Sandbox view

Groups, guests, members and Business replies run in the sandbox view. Owner, executor and task runs do not.

| Package | Install | Gives |
| --- | --- | --- |
| **bubblewrap** (`bwrap`) | `apt install bubblewrap` | The view |
| **socat** | `apt install socat` | A restricted network for the view |

**With `bwrap`:** root is read-only. Home directories, this repo, `.env`, `.data` and every provider's login are hidden. The boot log says `Sandbox view: <path>`, or warns if `bwrap` is missing or cannot create namespaces.

**Without `bwrap`,** a light run can read every file the service account can.

On Codex, the view holds only `~/.codex/auth.json`. With another `model_provider` or a keyring login, light runs fail once `bwrap` is installed.

**With `socat`:** a light run reaches only the provider's hosts, never a dev server, the LAN or the tailnet. The boot log reads `Sandbox view: <bwrap>, network through <socat>`. Blocked connections log as `Sandbox network refused`.

**Host network fallback.** Without `socat`, or when the bot's env sets `HTTPS_PROXY` or `HTTP_PROXY`, views share the host network and the log warns `host network`. Light runs can then reach ports on `127.0.0.1`.

## Forum supergroup (optional, recommended)

Topics let the owner run several conversations at once, in parallel.

1. Create a supergroup. In its settings, turn **Topics** on.
2. Add the bot as an **administrator** with permission to manage topics.
3. Create one topic per subject.
4. **Send `/setworkspace` in the group.** Owner only. Nothing else records the workspace.

Send it from the topic where the bot should post startup notices and task results. `/settings` shows the workspace and can forget it.

Check it landed:

```bash
sqlite3 .data/bot.db "select key, value from settings"
```

To pin it by hand instead (a supergroup chat id is negative, e.g. `-1001234567890`):

```bash
sqlite3 .data/bot.db \
  "insert into settings (key, value, updated_at) values ('workspace_chat_id', '-1001234567890', unixepoch()*1000)
   on conflict(key) do update set value = excluded.value, updated_at = excluded.updated_at"
```

The workspace forum gets the owner's file access, but no account apps, plugins or inherited MCP servers.
