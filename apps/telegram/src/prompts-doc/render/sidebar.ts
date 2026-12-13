import type { Doc } from "../types";
import { esc } from "./escape";
import { variantAnchor, variantTotal } from "./model";

export const renderToc = (doc: Doc) => {
  const sections = doc.sections
    .map((section) => {
      const items = section.variants
        .map((variant) => {
          const id = variantAnchor(section, variant);
          return `<li data-toc="${esc(id)}" data-label="${esc(variant.label.toLowerCase())}"><a href="#${esc(id)}">${esc(variant.label)} <span class="n" data-total="${esc(id)}">${variantTotal(variant, doc)}</span></a></li>`;
        })
        .join("");
      return `<li><a class="sec" href="#${esc(section.id)}">${esc(section.title)}</a><ul>${items}</ul></li>`;
    })
    .join("");
  return `<nav class="toc" aria-label="Contents"><input type="search" id="filter" placeholder="Filter variants" aria-label="Filter variants"><ul>${sections}</ul></nav>`;
};

const GROUP_ORDER = [
  "persona",
  "run",
  "task",
  "chat",
  "paths",
  "files",
] as const;

const renderVar = (v: Doc["vars"][number]) =>
  `<label><span>${esc(v.label)}</span><input type="text" data-var="${esc(v.key)}" value="${esc(v.sample)}"></label>`;

const renderSwitch = (s: Doc["switches"][number]) =>
  `<label><span>${esc(s.label)}</span><select data-sw="${esc(s.key)}">${s.options
    .map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`)
    .join("")}</select></label>`;

export const renderVarsPanel = (doc: Doc) => {
  const groups = GROUP_ORDER.flatMap((group) => {
    const vars = doc.vars.filter((v) => v.group === group);
    return vars.length === 0 ? [] : [{ group, vars }];
  });
  const switches =
    doc.switches.length === 0
      ? ""
      : `<fieldset><legend>Switches</legend>${doc.switches.map(renderSwitch).join("")}</fieldset>`;
  const fields = groups
    .map(
      (g) =>
        `<fieldset><legend>${esc(g.group)}</legend>${g.vars.map(renderVar).join("")}</fieldset>`
    )
    .join("");
  return `<details class="vars"><summary>Variables</summary><div class="vars-body">${switches}${fields}</div></details>`;
};
