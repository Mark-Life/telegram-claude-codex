import { TOKEN_RE } from "../vars";
import { esc } from "./escape";

const SPAN_OR_TAG = new RegExp(`(<[^>]*>)|${TOKEN_RE.source}`, "gu");

interface VarInfo {
  readonly label: string;
  readonly sample: string;
}

export type VarTable = ReadonlyMap<string, VarInfo>;

export const varTable = (
  vars: readonly { key: string; label: string; sample: string }[]
): VarTable => new Map(vars.map((v) => [v.key, v]));

/** Swap each token in text positions (never inside a tag) for a live span. */
export const injectVars = (html: string, table: VarTable) =>
  html.replaceAll(
    SPAN_OR_TAG,
    (whole, tag: string | undefined, key: string | undefined) => {
      if (tag !== undefined || key === undefined) {
        return whole;
      }
      const info = table.get(key);
      const label = info?.label ?? key;
      return `<span class="v" data-v="${esc(key)}" title="${esc(label)}">${esc(info?.sample ?? key)}</span>`;
    }
  );

export const markdown = (text: string) =>
  Bun.markdown.html(text, {
    hardSoftBreaks: true,
    noHtmlBlocks: true,
    noHtmlSpans: true,
  });

export const renderBody = (
  text: string,
  format: "json" | "text",
  table: VarTable
) =>
  injectVars(
    format === "json" ? `<pre><code>${esc(text)}</code></pre>` : markdown(text),
    table
  );

export const renderMarkdown = (text: string, table: VarTable) =>
  injectVars(markdown(text), table);
