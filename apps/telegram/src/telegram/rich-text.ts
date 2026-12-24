import type { Message, RichBlock, RichText } from "grammy/types";

/** Rich text as plain words, a link keeping its address. */
const plainOf = (text: RichText): string => {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Telegram's own union: a bare string is its plain-text member
  if (typeof text === "string") {
    return text;
  }
  if (Array.isArray(text)) {
    return text.map(plainOf).join("");
  }
  if (text.type === "url") {
    const words = plainOf(text.text);
    return words === text.url ? words : `${words} (${text.url})`;
  }
  if (text.type === "button") {
    return plainOf(text.button.text);
  }
  if (text.type === "custom_emoji") {
    return text.alternative_text;
  }
  if (text.type === "mathematical_expression") {
    return text.expression;
  }
  return text.type === "anchor" ? "" : plainOf(text.text);
};

/** Lines of text, the empty ones left out. */
const joined = (lines: readonly string[]) =>
  lines.filter((line) => line.length > 0).join("\n");

/** One block as plain text; empty for one that holds no words. */
const blockText = (block: RichBlock): string => {
  if (block.type === "list") {
    return block.items
      .map(({ blocks, label }) => `${label} ${joined(blocks.map(blockText))}`)
      .join("\n");
  }
  if (block.type === "table") {
    return block.cells
      .map((row) => row.map(({ text }) => plainOf(text ?? "")).join(" | "))
      .join("\n");
  }
  if (block.type === "details") {
    return joined([plainOf(block.summary), ...block.blocks.map(blockText)]);
  }
  if (block.type === "blockquote") {
    return joined(block.blocks.map(blockText));
  }
  if (block.type === "buttons") {
    return block.buttons.map(({ text }) => plainOf(text)).join(" | ");
  }
  if (block.type === "mathematical_expression") {
    return block.expression;
  }
  if ("text" in block) {
    return plainOf(block.text);
  }
  return "caption" in block && block.caption !== undefined
    ? plainOf(block.caption.text)
    : "";
};

/** The parts of a message `wordsOf` reads. */
export type Worded = Pick<Message, "caption" | "rich_message" | "text">;

/**
 * The words of a message: its text, its caption, or the text of a rich
 * message, which Telegram delivers as blocks with no `text` at all. The bot's
 * own answers and task reports are rich messages.
 */
export const wordsOf = (message: Worded | undefined) =>
  message?.text ??
  message?.caption ??
  joined((message?.rich_message?.blocks ?? []).map(blockText));
