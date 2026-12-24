import { describe, expect, test } from "bun:test";

import type { Message, RichBlock } from "grammy/types";

import { buildPromptWithReplyContext } from "./helpers";

const BOT = 9;
const bot = { first_name: "Bot", id: BOT, is_bot: true };
const owner = { first_name: "Owner", id: 7, is_bot: false };

type Replied = Pick<Message, "from" | "rich_message" | "text">;

/** A message replying to `replied`, in a topic when it has a thread id. */
const replying = (replied: Replied, threadId?: number) => ({
  message: {
    message_thread_id: threadId,
    reply_to_message: { message_id: 40, ...replied },
  },
});

const paragraph = (text: string): RichBlock => ({ text, type: "paragraph" });

describe("buildPromptWithReplyContext", () => {
  test("quotes a message the bot itself posted", () => {
    const prompt = buildPromptWithReplyContext(
      replying({ from: bot, text: "10 of 23 videos are up" }),
      "Send me the link",
      BOT
    );
    expect(prompt).toContain('text="10 of 23 videos are up"');
    expect(prompt.endsWith("\n\nSend me the link")).toBe(true);
  });

  test("quotes a rich message, which has blocks and no text", () => {
    const prompt = buildPromptWithReplyContext(
      replying({
        from: bot,
        rich_message: {
          blocks: [
            {
              size: 2,
              text: { text: "Report", type: "bold" },
              type: "heading",
            },
            {
              items: [
                { blocks: [paragraph("first")], label: "1." },
                {
                  blocks: [
                    {
                      text: [
                        "see ",
                        { text: "docs", type: "url", url: "https://x.test/" },
                      ],
                      type: "paragraph",
                    },
                  ],
                  label: "2.",
                },
              ],
              type: "list",
            },
            {
              cells: [
                [
                  { align: "left", text: "a", valign: "top" },
                  { align: "left", valign: "top" },
                  { align: "left", text: "c", valign: "top" },
                ],
              ],
              type: "table",
            },
            { type: "divider" },
          ],
        },
      }),
      "What is this?",
      BOT
    );
    expect(prompt).toContain(
      `text=${JSON.stringify("Report\n1. first\n2. see docs (https://x.test/)\na |  | c")}`
    );
  });

  test("still quotes another person", () => {
    expect(
      buildPromptWithReplyContext(
        replying({ from: owner, text: "hello" }),
        "why?",
        BOT
      )
    ).toContain('text="hello"');
  });

  test("leaves out the bot's opener that Telegram attaches in a topic", () => {
    expect(
      buildPromptWithReplyContext(
        replying({ from: bot, text: "Topic opened" }, 40),
        "next",
        BOT
      )
    ).toBe("next");
  });

  test("a message that replies to nothing stays as it is", () => {
    expect(buildPromptWithReplyContext({ message: {} }, "hi", BOT)).toBe("hi");
  });
});
