import type { DocVar } from "./vars";

/** Where a block's text is written: repo-relative path and 1-based line. */
export interface SourceRef {
  readonly file: string;
  readonly line: number;
}

/** A page-wide switch whose value picks between a block's alternatives. */
export interface DocSwitch {
  readonly key: string;
  readonly label: string;
  readonly options: readonly {
    readonly label: string;
    readonly value: string;
  }[];
}

/** Switch keys and the value each must have. */
export type SwitchValues = Readonly<Record<string, string>>;

/** One alternative text of a block, shown when every switch in `when` matches. */
export interface BlockAlt {
  readonly text: string;
  readonly when: SwitchValues;
}

/**
 * One labelled piece of what a model receives. `text` holds `⟦key⟧` tokens
 * where a variable lands. `json` is shown as a code block, `text` as
 * Markdown. `alts`, when given, replaces `text` by switch.
 */
export interface DocBlock {
  readonly alts?: readonly BlockAlt[];
  readonly format: "json" | "text";
  readonly kind: string;
  readonly source: SourceRef;
  readonly text: string;
  readonly title: string;
}

/** Where a provider puts a group of blocks: the system prompt, the turn, a tool list. */
export interface DocPart {
  readonly blocks: readonly DocBlock[];
  readonly channel: string;
}

/** One distinct text, with every combination of dimensions that produces it. */
export interface DocVariant {
  readonly id: string;
  readonly label: string;
  readonly parts: readonly DocPart[];
  readonly when: readonly SwitchValues[];
}

export interface DocSection {
  readonly id: string;
  /** Markdown. */
  readonly intro: string;
  readonly title: string;
  readonly variants: readonly DocVariant[];
}

export interface Doc {
  readonly commit: string;
  readonly generatedAt: string;
  readonly sections: readonly DocSection[];
  readonly switches: readonly DocSwitch[];
  /** Markdown: how token counts are estimated. */
  readonly tokenNote: string;
  readonly vars: readonly DocVar[];
}
