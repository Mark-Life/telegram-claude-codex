import { estimateTokens } from "../tokens";
import type { Doc, DocBlock, DocSection, DocVariant } from "../types";
import { TOKEN_RE } from "../vars";
import { slug } from "./escape";

export type Values = Readonly<Record<string, string>>;

export const sampleMap = (doc: Doc): Values =>
  Object.fromEntries(doc.vars.map((v) => [v.key, v.sample]));

export const defaultSwitches = (doc: Doc): Values =>
  Object.fromEntries(
    doc.switches.map((s) => [s.key, s.options[0]?.value ?? ""])
  );

export const fill = (text: string, samples: Values) =>
  text.replaceAll(TOKEN_RE, (whole, key: string) => samples[key] ?? whole);

const matches = (when: Values, current: Values) =>
  Object.entries(when).every(([key, value]) => current[key] === value);

/** The alternative a block shows under the given switch values. */
export const pickText = (block: DocBlock, current: Values) => {
  const alts = block.alts ?? [];
  const alt = alts.find((a) => matches(a.when, current)) ?? alts[0];
  return alt?.text ?? block.text;
};

export const blockTokens = (block: DocBlock, doc: Doc) =>
  estimateTokens(fill(pickText(block, defaultSwitches(doc)), sampleMap(doc)));

export const variantBlocks = (variant: DocVariant) =>
  variant.parts.flatMap((part) => part.blocks);

export const variantTotal = (variant: DocVariant, doc: Doc) =>
  variantBlocks(variant).reduce(
    (sum, block) => sum + blockTokens(block, doc),
    0
  );

export const variantAnchor = (section: DocSection, variant: DocVariant) =>
  `${slug(section.id)}--${slug(variant.id)}`;

export interface MatrixKind {
  readonly kind: string;
  readonly title: string;
}

/** Every distinct block kind, in order of first appearance. */
export const matrixKinds = (doc: Doc): readonly MatrixKind[] => {
  const seen = new Map<string, string>();
  for (const section of doc.sections) {
    for (const variant of section.variants) {
      for (const block of variantBlocks(variant)) {
        if (!seen.has(block.kind)) {
          seen.set(block.kind, block.title);
        }
      }
    }
  }
  return [...seen].map(([kind, title]) => ({ kind, title }));
};
