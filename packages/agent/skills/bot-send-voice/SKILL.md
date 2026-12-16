---
name: bot-send-voice
description: Use only when the user explicitly asks for a voice message, voice note or audio answer.
---

# Send a voice message

Do the work as for a text answer, then deliver it by voice.

## 1. Write the script

- Plain spoken text: no markdown, lists, emoji, links, code or file paths.
- Short sentences. Answer first. Order by words ("First, …"), pauses by paragraph breaks.
- Write numbers, dates, units and symbols as words. Expand abbreviations not said as written.
- Use the user's language. Length: as asked, else 1-3 minutes (~150 words a minute). Max 15,000 characters; send longer answers as text with a short spoken summary.
- Audio tags like `[warmly]` work on Eleven v4: use rarely. The helper strips them for other models.

## 2. Send

Helper: this file's path with `skills/bot-send-voice/SKILL.md` replaced by `scripts/send-voice-to-user.ts`. Save the script to a new file in `$TMPDIR` (or the system temp dir), then:

```
bun <that absolute path> --text-file <absolute script path> --chat <id> [--thread <id>] [--caption <short text>]
```

Copy `--chat` and, if present, `--thread` unchanged from your prompt's `Chat for bot-* skills:` line (it may be in the bot's language). If that line has no `--thread`, omit it.

Success prints `Sent voice: …`. Delete the script file. The voice and model are set by the owner in `/settings`; never pick them.

## 3. Reply in text

One or two sentences on what the voice message covers, plus a short list of anything that does not work spoken (links, code, figures).

## Failures

- `Voice messages are not set up`: the bot needs `ELEVENLABS_API_KEY` in its `.env` and a restart.
- `has no voices`: the user must add one in ElevenLabs (My Voices).
- Any other error: say it in one sentence.

In every failure answer in text. Never send audio another way or call the Telegram or ElevenLabs API directly.
