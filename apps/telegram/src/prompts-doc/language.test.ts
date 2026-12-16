import { describe, expect, test } from "bun:test";

import { buildDoc } from "./build";
import type { DocBlock } from "./types";

const CYRILLIC = /\p{Script=Cyrillic}/u;

/** Sections of prompts the bot's language decides. */
const BOT_LANGUAGE_SECTIONS = new Set([
  "api",
  "business",
  "chat",
  "skills",
  "tasks",
  "turn",
]);

/** A block's texts an English bot sends: its English alternatives, or its one text. */
const englishTexts = (block: DocBlock) =>
  block.alts === undefined
    ? [block.text]
    : block.alts
        .filter((alt) => alt.when.language !== "ru")
        .map((alt) => alt.text);

describe("prompt language", () => {
  const doc = buildDoc({ commit: "test", now: new Date(0) });

  test("an English bot's prompts hold no Cyrillic", () => {
    const leaks = doc.sections
      .filter((section) => BOT_LANGUAGE_SECTIONS.has(section.id))
      .flatMap((section) =>
        section.variants.flatMap((variant) =>
          variant.parts.flatMap((part) =>
            part.blocks.flatMap((block) =>
              englishTexts(block)
                .filter((text) => CYRILLIC.test(text))
                .map(
                  (text) => `${variant.id} ${block.kind}: ${text.slice(0, 120)}`
                )
            )
          )
        )
      );
    expect([...new Set(leaks)]).toEqual([]);
  });
});
