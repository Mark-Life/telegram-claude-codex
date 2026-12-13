import type { Fixtures } from "./fixtures";
import { buildScenario } from "./providers";
import type { Scenario } from "./providers";
import { collapse, withAlts } from "./segment";
import type { Piece } from "./segment";
import type { BlockAlt, DocSection } from "./types";
import { token } from "./vars";

export interface Labelled {
  readonly id: string;
  readonly label: string;
  readonly scenario: Scenario;
}

/** The user's own message, as a run's request. */
export const USER_MESSAGE: Piece = {
  kind: "request",
  text: token("userMessage"),
};

/** A request that is just its pieces, joined as the bot joins paragraphs. */
export const plain =
  (...pieces: readonly Piece[]) =>
  () => ({
    pieces,
    text: pieces.map((piece) => piece.text).join("\n\n"),
  });

/** A section of run kinds, each collapsed to its distinct texts. */
export const runSection = (input: {
  alts: ReadonlyMap<string, readonly BlockAlt[]>;
  fixtures: Fixtures;
  id: string;
  intro: string;
  scenarios: readonly Labelled[];
  title: string;
}): DocSection => ({
  id: input.id,
  intro: input.intro,
  title: input.title,
  variants: input.scenarios.flatMap((labelled) =>
    collapse(
      `${input.id}-${labelled.id}`,
      buildScenario(labelled.scenario, input.fixtures)
    ).map((variant) => ({
      ...variant,
      label: `${labelled.label} · ${variant.label}`,
      parts: withAlts(variant.parts, input.alts),
    }))
  ),
});
