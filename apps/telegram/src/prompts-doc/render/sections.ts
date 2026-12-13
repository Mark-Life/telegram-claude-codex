import { estimateTokens } from "../tokens";
import type { Doc, DocBlock, DocPart, DocSection, DocVariant } from "../types";
import { renderBody, renderMarkdown } from "./body";
import type { VarTable } from "./body";
import { esc } from "./escape";
import {
  blockTokens,
  fill,
  sampleMap,
  defaultSwitches,
  pickText,
  variantAnchor,
  variantTotal,
} from "./model";
import { renderWhen } from "./when";

interface Ctx {
  readonly doc: Doc;
  readonly table: VarTable;
}

const renderAlts = (block: DocBlock, ctx: Ctx) => {
  const shown = pickText(block, defaultSwitches(ctx.doc));
  return (block.alts ?? [])
    .map((alt) => {
      const hidden = alt.text === shown ? "" : " hidden";
      const label = Object.entries(alt.when)
        .map(([k, v]) => `${k}=${v}`)
        .join(", ");
      return `<div class="body" data-n="${estimateTokens(fill(alt.text, sampleMap(ctx.doc)))}" data-when="${esc(JSON.stringify(alt.when))}"${hidden}><p class="alt-when">${esc(label)}</p>${renderBody(alt.text, block.format, ctx.table)}</div>`;
    })
    .join("");
};

const renderBlock = (block: DocBlock, ctx: Ctx) => {
  const bodies =
    block.alts === undefined
      ? `<div class="body" data-n="${blockTokens(block, ctx.doc)}">${renderBody(block.text, block.format, ctx.table)}</div>`
      : renderAlts(block, ctx);
  const source = `${block.source.file}:${block.source.line}`;
  return `<article class="blk" data-kind="${esc(block.kind)}"><header><h5>${esc(block.title)}</h5><span class="kind">${esc(block.kind)}</span><code class="src" title="Click to copy">${esc(source)}</code><span class="tok"><b data-tok>${blockTokens(block, ctx.doc)}</b> tok</span></header>${bodies}</article>`;
};

const renderPart = (part: DocPart, ctx: Ctx) =>
  `<section class="part"><h4>${esc(part.channel)}</h4>${part.blocks.map((b) => renderBlock(b, ctx)).join("")}</section>`;

const renderVariant = (section: DocSection, variant: DocVariant, ctx: Ctx) => {
  const id = variantAnchor(section, variant);
  return `<section class="variant" id="${esc(id)}" data-variant="${esc(id)}" data-label="${esc(variant.label.toLowerCase())}"><h3>${esc(variant.label)} <span class="tok"><b data-total="${esc(id)}">${variantTotal(variant, ctx.doc)}</b> tok</span></h3>${renderWhen(variant, ctx.doc)}${variant.parts.map((p) => renderPart(p, ctx)).join("")}</section>`;
};

export const renderSection = (section: DocSection, ctx: Ctx) =>
  `<section class="sec" id="${esc(section.id)}"><h2>${esc(section.title)}</h2><div class="intro">${renderMarkdown(section.intro, ctx.table)}</div>${section.variants.map((v) => renderVariant(section, v, ctx)).join("")}</section>`;
