import type { BlockAlt, DocBlock, SwitchValues } from "./types";

/** One setting combination's blocks and the switch values that pick it. */
export interface Combo {
  readonly blocks: readonly DocBlock[];
  readonly when: SwitchValues;
}

/** Each block keyed by its kind and how many of that kind came before it. */
const keyed = (blocks: readonly DocBlock[]) => {
  const seen = new Map<string, number>();
  return blocks.map((block) => {
    const index = seen.get(block.kind) ?? 0;
    seen.set(block.kind, index + 1);
    return { block, key: `${block.kind}#${index}` };
  });
};

/** Keys in order of first appearance, the fullest combination first. */
const orderOf = (combos: readonly Combo[]) => {
  let fullest: Combo | undefined;
  for (const combo of combos) {
    if (fullest === undefined || combo.blocks.length > fullest.blocks.length) {
      fullest = combo;
    }
  }
  const ordered = fullest === undefined ? combos : [fullest, ...combos];
  return [
    ...new Set(
      ordered.flatMap((combo) => keyed(combo.blocks).map((entry) => entry.key))
    ),
  ];
};

const withoutKey = (when: SwitchValues, key: string) =>
  Object.fromEntries(Object.entries(when).filter(([k]) => k !== key));

/** A switch matters to a block when two combinations differing only in it differ. */
const matters = (alts: readonly BlockAlt[], key: string) => {
  const texts = new Map<string, string>();
  return alts.some((alt) => {
    const rest = JSON.stringify(withoutKey(alt.when, key));
    const before = texts.get(rest);
    texts.set(rest, alt.text);
    return before !== undefined && before !== alt.text;
  });
};

/** Alternatives cut to the switches that change this block, deduplicated. */
const narrowAlts = (alts: readonly BlockAlt[]): readonly BlockAlt[] => {
  const keys = [...new Set(alts.flatMap((alt) => Object.keys(alt.when)))];
  const kept = keys.filter((key) => matters(alts, key));
  const unique = new Map<string, BlockAlt>();
  for (const alt of alts) {
    const when = Object.fromEntries(
      kept.map((key) => [key, alt.when[key] ?? ""])
    );
    unique.set(JSON.stringify(when), { text: alt.text, when });
  }
  return [...unique.values()];
};

/**
 * Fold the blocks every setting combination produced into one list: a block
 * that reads the same in all of them stays plain text, one that changes (or
 * is absent, as empty text) carries an alternative per combination. The
 * first combination holds the defaults.
 */
export const mergeCombos = (combos: readonly Combo[]): readonly DocBlock[] =>
  orderOf(combos).map((key) => {
    const found = combos.map((combo) => ({
      block: keyed(combo.blocks).find((entry) => entry.key === key)?.block,
      when: combo.when,
    }));
    const base = found.find((entry) => entry.block !== undefined)?.block;
    if (base === undefined) {
      throw new Error(`prompts-doc: block ${key} vanished`);
    }
    const alts = found.map((entry) => ({
      text: entry.block?.text ?? "",
      when: entry.when,
    }));
    return alts.every((alt) => alt.text === base.text)
      ? base
      : { ...base, alts: narrowAlts(alts), text: alts[0]?.text ?? "" };
  });
