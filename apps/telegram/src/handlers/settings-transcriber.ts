import { parseTranscriber, TRANSCRIBERS } from "@workspace/agent/transcribe";
import type { EngineGap } from "@workspace/agent/transcribe";
import { InlineKeyboard } from "grammy";

import { readCached } from "../bot-settings";
import { t } from "../i18n";
import type { TranscriberGaps } from "../settings/service";
import { escapeHtml } from "../telegram/format";

/**
 * «Расшифровка голосовых» in `/settings`: every engine that turns a voice
 * note into text, the picked one marked, and what one that is not ready
 * lacks. A press is `settings:transcriber:<engine>`, like the bot's other
 * settings; `SettingsService` refuses an engine that is not ready.
 */

/** The key a press on an engine writes. */
export const TRANSCRIBER_KEY = "transcriber";

/** The picked engine; a failed read rejects, like a toggle's. */
const readPicked = async () =>
  parseTranscriber(await readCached("transcriber"));

/** What an engine lacks, in the bot's language. */
const gapText = (gap: EngineGap) => {
  const copy = t().settings.transcriber.gaps;
  return gap.kind === "env" ? copy.env(gap.names) : copy[gap.kind];
};

/** The bot screen's row that opens this one: it names the picked engine. */
export const transcriberRow = async () => {
  const copy = t().settings;
  return copy.menu.open(
    `${copy.transcriber.label}: ${copy.transcriber.engines[await readPicked()].name}`
  );
};

/** What a press on an engine that is not ready answers. */
export const notReadyToast = (value: string, gaps: TranscriberGaps) => {
  const engine = TRANSCRIBERS.find((id) => id === value);
  const gap = engine === undefined ? undefined : gaps[engine];
  return gap === undefined
    ? t().settings.unknown
    : t().settings.transcriber.notReady(gapText(gap));
};

/** The screen's text (HTML) and keyboard. */
export const renderTranscriber = async (
  read: () => Promise<TranscriberGaps>
) => {
  const copy = t().settings.transcriber;
  const [picked, gaps] = await Promise.all([readPicked(), read()]);
  const keyboard = new InlineKeyboard();
  const blocks = TRANSCRIBERS.map((id) => {
    const { hint, name } = copy.engines[id];
    const gap = gaps[id];
    const marked = id === picked ? `✓ ${name}` : name;
    keyboard
      .text(
        gap === undefined ? marked : copy.unready(marked),
        `settings:${TRANSCRIBER_KEY}:${id}`
      )
      .row();
    return [
      `<b>${escapeHtml(marked)}</b>`,
      escapeHtml(hint),
      ...(gap === undefined ? [] : [escapeHtml(copy.notReady(gapText(gap)))]),
    ].join("\n");
  });
  return {
    keyboard: keyboard.text(t().settings.defaults.back, "menu:bot"),
    text: [
      `<b>${escapeHtml(copy.label)}</b>`,
      escapeHtml(copy.hint),
      ...blocks,
    ].join("\n\n"),
  };
};
