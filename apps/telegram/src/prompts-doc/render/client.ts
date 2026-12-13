import { estimateTokens } from "../tokens";

const CLIENT_BODY = `
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const switches = () => Object.fromEntries($$("select[data-sw]").map((s) => [s.dataset.sw, s.value]));
const matches = (when, cur) => Object.entries(when).every(([k, v]) => cur[k] === v);

const pickAlts = () => {
  const cur = switches();
  for (const blk of $$(".blk")) {
    const alts = $$(":scope > .body[data-when]", blk);
    if (alts.length === 0) continue;
    const pick = alts.find((a) => matches(JSON.parse(a.dataset.when), cur)) ?? alts[0];
    for (const a of alts) a.hidden = a !== pick;
    blk.hidden = pick.textContent.trim() === "";
  }
};

const bodyOf = (blk) => $$(":scope > .body", blk).find((b) => !b.hidden);

for (const body of $$(".body")) body.dataset.base = String(estimateTokens(body.textContent));

const recount = () => {
  const perVariant = new Map();
  for (const blk of $$(".blk")) {
    if (blk.hidden) continue;
    const body = bodyOf(blk);
    const tok = blk.querySelector("[data-tok]");
    const n = Math.max(0, Number(body.dataset.n) + estimateTokens(body.textContent) - Number(body.dataset.base));
    tok.textContent = String(n);
    const id = blk.closest("[data-variant]").dataset.variant;
    const cells = perVariant.get(id) ?? new Map();
    cells.set(blk.dataset.kind, (cells.get(blk.dataset.kind) ?? 0) + n);
    perVariant.set(id, cells);
  }
  for (const [id, cells] of perVariant) {
    const total = [...cells.values()].reduce((a, b) => a + b, 0);
    for (const el of $$('[data-total="' + id + '"]')) el.textContent = String(total);
    for (const cell of $$('tr[data-row="' + id + '"] [data-cell]')) {
      cell.textContent = cells.get(cell.dataset.cell) ?? "";
    }
  }
};

const refresh = () => { pickAlts(); recount(); };

for (const input of $$("input[data-var]")) {
  input.addEventListener("input", () => {
    for (const el of $$('.v[data-v="' + input.dataset.var + '"]')) el.textContent = input.value;
    recount();
  });
}
for (const select of $$("select[data-sw]")) select.addEventListener("change", refresh);

$$(".src").forEach((el) => el.addEventListener("click", () => navigator.clipboard?.writeText(el.textContent)));

document.getElementById("filter").addEventListener("input", (e) => {
  const q = e.target.value.trim().toLowerCase();
  for (const el of $$("[data-label]")) el.hidden = q !== "" && !el.dataset.label.includes(q);
  for (const row of $$("tr[data-row]")) {
    const v = document.getElementById(row.dataset.row);
    row.hidden = v?.hidden ?? false;
  }
});

refresh();
`;

export const CLIENT_JS = `const estimateTokens = ${estimateTokens.toString()};\n${CLIENT_BODY}`;
