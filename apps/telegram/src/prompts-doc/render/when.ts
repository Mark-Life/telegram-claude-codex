import type { Doc, DocVariant } from "../types";
import { esc } from "./escape";

type Row = ReadonlyMap<string, ReadonlySet<string>>;

const rowOf = (record: Readonly<Record<string, string>>): Row =>
  new Map(
    Object.entries(record).map(([key, value]) => [key, new Set([value])])
  );

const sameSet = (
  a: ReadonlySet<string> | undefined,
  b: ReadonlySet<string> | undefined
) =>
  a !== undefined &&
  b !== undefined &&
  a.size === b.size &&
  [...a].every((x) => b.has(x));

/** The one key two rows differ on, when every other key is equal. */
const soleDifference = (a: Row, b: Row) => {
  const keys = new Set([...a.keys(), ...b.keys()]);
  const differing = [...keys].filter((key) => !sameSet(a.get(key), b.get(key)));
  return differing.length === 1 ? differing[0] : undefined;
};

const merge = (a: Row, b: Row, key: string): Row =>
  new Map([
    ...a,
    [key, new Set([...(a.get(key) ?? []), ...(b.get(key) ?? [])])],
  ]);

const mergeOnce = (rows: readonly Row[]): readonly Row[] | undefined => {
  for (const [i, a] of rows.entries()) {
    for (const [j, b] of rows.entries()) {
      const key = j > i ? soleDifference(a, b) : undefined;
      if (key !== undefined) {
        return [...rows.filter((_, n) => n !== i && n !== j), merge(a, b, key)];
      }
    }
  }
  return undefined;
};

const collapse = (rows: readonly Row[]): readonly Row[] => {
  const next = mergeOnce(rows);
  return next === undefined ? rows : collapse(next);
};

const optionLabel = (doc: Doc, key: string, value: string) =>
  doc.switches
    .find((s) => s.key === key)
    ?.options.find((o) => o.value === value)?.label ?? value;

const headerLabel = (doc: Doc, key: string) =>
  doc.switches.find((s) => s.key === key)?.label ?? key;

/** Small table of the dimension combinations that give this variant's text. */
export const renderWhen = (variant: DocVariant, doc: Doc) => {
  const keys = [
    ...new Set(variant.when.flatMap((record) => Object.keys(record))),
  ];
  if (keys.length === 0) {
    return "";
  }
  const rows = collapse(variant.when.map(rowOf));
  const head = keys
    .map((key) => `<th>${esc(headerLabel(doc, key))}</th>`)
    .join("");
  const body = rows
    .map((row) => {
      const cells = keys.map((key) => {
        const values = [...(row.get(key) ?? [])].map((v) =>
          optionLabel(doc, key, v)
        );
        return `<td>${values.length === 0 ? '<span class="muted">any</span>' : esc(values.join(", "))}</td>`;
      });
      return `<tr>${cells.join("")}</tr>`;
    })
    .join("");
  return `<table class="when"><caption>When</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
};
