import { everyLanguage } from "@workspace/agent/prompt-copy";

import { KINDS, openerKind } from "./kinds";
import type { Kind, KindId } from "./kinds";
import type {
  BlockAlt,
  DocBlock,
  DocPart,
  DocVariant,
  SwitchValues,
} from "./types";

/** A piece of a request the doc built with a real builder, so it is found whole. */
export interface Piece {
  readonly kind: KindId;
  readonly text: string;
}

/** Lines a wrapper writes between pieces, with the block they belong to. */
const MARKERS = new Map<string, KindId>([
  ...everyLanguage((copy) => [copy.carried, "carried"] as const),
  ...everyLanguage((copy) => [copy.currentRequest, "currentRequest"] as const),
]);

/** How much of an unclaimed paragraph the build error quotes. */
const QUOTED_CHARS = 300;

/** Lines a wrapper writes around pieces, with the block they belong to. */
const MARKER_PATTERNS: readonly (readonly [RegExp, KindId])[] = everyLanguage(
  (copy) =>
    [
      new RegExp(
        `^${copy.forward
          .burst(0)
          .split("0")
          .map((part) => RegExp.escape(part))
          .join("\\d+")}$`,
        "u"
      ),
      "burst",
    ] as const
);

const blockOf = (kind: Kind, text: string): DocBlock => ({
  format: "text",
  kind: kind.kind,
  source: kind.source,
  text,
  title: kind.title,
});

/** Paragraphs between known pieces: a run block by its opener, or a marker. */
const paragraphs = (text: string, glue: KindId): readonly DocBlock[] =>
  text.split(/\n{2,}/u).flatMap((raw) => {
    const paragraph = raw.trim();
    if (paragraph.length === 0) {
      return [];
    }
    const marker = MARKERS.get(paragraph);
    const pattern = MARKER_PATTERNS.find(([re]) => re.test(paragraph));
    const kind =
      openerKind(paragraph) ??
      (pattern === undefined ? undefined : KINDS[pattern[1]]) ??
      (marker === undefined
        ? undefined
        : KINDS[
            marker === "currentRequest" && glue === "groupRequest"
              ? glue
              : marker
          ]);
    if (kind === undefined) {
      throw new Error(
        `prompts-doc: a paragraph no builder claims:\n${paragraph.slice(0, QUOTED_CHARS)}`
      );
    }
    return [blockOf(kind, paragraph)];
  });

/** The earliest piece in `text`, the longest when two start together. */
const firstPiece = (text: string, pieces: readonly Piece[]) => {
  let best: { at: number; piece: Piece } | undefined;
  for (const piece of pieces) {
    const at = piece.text.length === 0 ? -1 : text.indexOf(piece.text);
    const better =
      best === undefined ||
      at < best.at ||
      (at === best.at && piece.text.length > best.piece.text.length);
    if (at !== -1 && better) {
      best = { at, piece };
    }
  }
  return best;
};

/**
 * Cut what a provider sends into labelled blocks: the pieces the doc built
 * itself, found whole, and every other paragraph by its opener. A paragraph
 * nothing claims fails the build, so a new block cannot go unlabelled.
 */
export const segment = (input: {
  glue: KindId | undefined;
  pieces: readonly Piece[];
  text: string;
}): readonly DocBlock[] => {
  const glue = input.glue ?? "currentRequest";
  const hit = firstPiece(input.text, input.pieces);
  if (hit === undefined) {
    return paragraphs(input.text, glue);
  }
  return [
    ...paragraphs(input.text.slice(0, hit.at), glue),
    blockOf(KINDS[hit.piece.kind], hit.piece.text.trim()),
    ...segment({
      ...input,
      text: input.text.slice(hit.at + hit.piece.text.length),
    }),
  ];
};

/**
 * Give each block of a kind with alternatives (persona, language) its alts,
 * crossed with the settings alternatives it already has.
 */
export const withAlts = (
  parts: readonly DocPart[],
  alts: ReadonlyMap<string, readonly BlockAlt[]>
): readonly DocPart[] =>
  parts.map((part) => ({
    ...part,
    blocks: part.blocks.map((block) => {
      const found = alts.get(block.kind);
      if (found === undefined) {
        return block;
      }
      if (block.alts === undefined) {
        return { ...block, alts: found };
      }
      return {
        ...block,
        alts: block.alts.flatMap((alt) =>
          alt.text === block.text
            ? found.map((own) => ({
                text: own.text,
                when: { ...alt.when, ...own.when },
              }))
            : [alt]
        ),
      };
    }),
  }));

/** One built text and the dimension values that produced it. */
export interface Built {
  readonly parts: readonly DocPart[];
  readonly when: SwitchValues;
}

const valueOf = (when: SwitchValues, key: string) => {
  const value = when[key];
  return value === undefined ? [] : [value];
};

/** The dimension values a group has, skipping a dimension it spans fully. */
const labelOf = (when: readonly Built["when"][], builds: readonly Built[]) => {
  const keys = [...new Set(builds.flatMap((build) => Object.keys(build.when)))];
  const parts = keys.flatMap((key) => {
    const mine = new Set(when.flatMap((w) => valueOf(w, key)));
    const all = new Set(builds.flatMap((b) => valueOf(b.when, key)));
    return mine.size === 0 || mine.size === all.size
      ? []
      : [`${key}: ${[...mine].join("/")}`];
  });
  return parts.length === 0 ? "Other" : parts.join(", ");
};

/** Merge builds whose text is the same; each keeps every `when` that made it. */
export const collapse = (
  id: string,
  builds: readonly Built[]
): readonly DocVariant[] => {
  const groups = new Map<
    string,
    { parts: readonly DocPart[]; when: Built["when"][] }
  >();
  for (const build of builds) {
    const key = JSON.stringify(build.parts);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { parts: build.parts, when: [build.when] });
    } else {
      group.when.push(build.when);
    }
  }
  const all = [...groups.values()];
  return all.map((group, index) => ({
    id: `${id}-${index + 1}`,
    label: all.length === 1 ? "All settings" : labelOf(group.when, builds),
    parts: group.parts,
    when: group.when,
  }));
};
