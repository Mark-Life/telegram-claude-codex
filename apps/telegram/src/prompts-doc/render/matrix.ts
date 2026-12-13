import type { Doc } from "../types";
import { esc } from "./escape";
import {
  blockTokens,
  matrixKinds,
  variantAnchor,
  variantBlocks,
  variantTotal,
} from "./model";

export const renderMatrix = (doc: Doc) => {
  const kinds = matrixKinds(doc);
  const head = kinds
    .map((k) => `<th title="${esc(k.kind)}">${esc(k.title)}</th>`)
    .join("");
  const rows = doc.sections.flatMap((section) =>
    section.variants.map((variant) => {
      const id = variantAnchor(section, variant);
      const cells = kinds.map(({ kind }) => {
        const sum = variantBlocks(variant)
          .filter((block) => block.kind === kind)
          .reduce((acc, block) => acc + blockTokens(block, doc), 0);
        return `<td class="num" data-cell="${esc(kind)}">${sum === 0 ? "" : sum}</td>`;
      });
      return `<tr data-row="${esc(id)}"><th scope="row"><a href="#${esc(id)}"><span class="muted">${esc(section.title)} /</span> ${esc(variant.label)}</a></th>${cells.join("")}<td class="num total" data-total="${esc(id)}">${variantTotal(variant, doc)}</td></tr>`;
    })
  );
  return `<div class="matrix-wrap"><table class="matrix"><thead><tr><th>Variant</th>${head}<th class="total">Total</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
};
