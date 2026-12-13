import type { Doc } from "../types";
import { renderMarkdown, varTable } from "./body";
import { CLIENT_JS } from "./client";
import { esc } from "./escape";
import { renderMatrix } from "./matrix";
import { renderSection } from "./sections";
import { renderToc, renderVarsPanel } from "./sidebar";
import { STYLES } from "./styles";

const TITLE = "Prompts the bot sends to models";

export const renderDoc = (doc: Doc): string => {
  const ctx = { doc, table: varTable(doc.vars) };
  const head = `<header><h1>${esc(TITLE)}</h1><p class="muted">Generated ${esc(doc.generatedAt)} · commit <code>${esc(doc.commit)}</code></p><div class="matrix-note">${renderMarkdown(doc.tokenNote, ctx.table)}</div></header>${renderMatrix(doc)}`;
  const sections = doc.sections.map((s) => renderSection(s, ctx)).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(TITLE)}</title><style>${STYLES}</style></head><body><aside>${renderToc(doc)}</aside><main>${head}${sections}</main>${renderVarsPanel(doc)}<script>${CLIENT_JS}</script></body></html>`;
};
