export const STYLES = `
:root {
  color-scheme: light dark;
  --bg: #fff; --fg: #1d2127; --muted: #697079; --line: #dde1e6; --card: #f7f8fa;
  --accent: #2b6cd4; --v-bg: #fff1b8; --v-fg: #5c4400; --head: #eef0f3;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #14171b; --fg: #dde1e6; --muted: #8b939c; --line: #2c3239; --card: #1b1f24;
    --accent: #7aa8f0; --v-bg: #4a3d0f; --v-fg: #ffe28a; --head: #232830;
  }
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 1rem; }
body {
  margin: 0; background: var(--bg); color: var(--fg); line-height: 1.6;
  font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
  display: grid; grid-template-columns: 290px minmax(0, 1fr);
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
code, pre, .src { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: .88em; }
.muted { color: var(--muted); }
aside {
  position: sticky; top: 0; align-self: start; height: 100vh; overflow: auto;
  padding: 1rem; border-right: 1px solid var(--line); font-size: .9rem; line-height: 1.4;
}
.toc ul { list-style: none; margin: 0; padding: 0; }
.toc ul ul { margin: .15rem 0 .6rem .6rem; }
.toc li a { display: flex; justify-content: space-between; gap: .5rem; padding: .15rem .3rem; border-radius: 4px; color: inherit; }
.toc li a:hover { background: var(--head); text-decoration: none; }
.toc a.sec { font-weight: 600; margin-top: .4rem; }
.toc .n { color: var(--muted); font-variant-numeric: tabular-nums; }
#filter { width: 100%; padding: .4rem .5rem; margin-bottom: .6rem; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: inherit; }
main { padding: 2rem clamp(1rem, 4vw, 3rem) 6rem; min-width: 0; }
main > header, .sec > h2, .intro, .variant, .matrix-note { max-width: 72ch; }
.variant { max-width: 100ch; }
h1 { font-size: 1.9rem; line-height: 1.2; margin: 0 0 .3rem; }
h2 { font-size: 1.5rem; margin: 3rem 0 .5rem; padding-top: 1rem; border-top: 1px solid var(--line); }
h3 { font-size: 1.2rem; margin: 2.2rem 0 .6rem; }
h4 { font-size: .8rem; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); margin: 1.4rem 0 .5rem; }
h5 { font-size: .95rem; margin: 0; }
.tok { color: var(--muted); font-size: .85rem; font-weight: 400; white-space: nowrap; }
.tok b { color: var(--fg); font-variant-numeric: tabular-nums; }
.matrix-wrap { overflow: auto; max-height: 70vh; border: 1px solid var(--line); border-radius: 8px; margin: 1.2rem 0; max-width: 100%; }
.matrix { min-width: 100%; border-collapse: separate; border-spacing: 0; font-size: .82rem; }
.matrix th, .matrix td { padding: .3rem .6rem; border-bottom: 1px solid var(--line); background: var(--bg); }
.matrix thead th { position: sticky; top: 0; z-index: 2; background: var(--head); text-align: left; vertical-align: bottom; max-width: 8rem; font-weight: 600; }
.matrix tbody th { position: sticky; left: 0; z-index: 1; text-align: left; font-weight: 400; min-width: 16rem; max-width: 22rem; background: var(--bg); }
.matrix thead th:first-child { left: 0; z-index: 3; }
.matrix td.num { text-align: right; font-variant-numeric: tabular-nums; }
.matrix td.total, .matrix th.total { font-weight: 600; border-left: 1px solid var(--line); }
.matrix tbody tr:hover td, .matrix tbody tr:hover th { background: var(--card); }
table.when { border-collapse: collapse; font-size: .85rem; margin: .4rem 0 1rem; }
table.when caption { text-align: left; color: var(--muted); font-size: .75rem; text-transform: uppercase; letter-spacing: .06em; padding-bottom: .2rem; }
table.when th, table.when td { border: 1px solid var(--line); padding: .2rem .6rem; text-align: left; }
table.when th { background: var(--head); font-weight: 600; }
.blk { border: 1px solid var(--line); border-radius: 8px; background: var(--card); margin: .8rem 0; overflow: hidden; }
.blk > header { display: flex; flex-wrap: wrap; align-items: baseline; gap: .3rem .8rem; padding: .5rem .8rem; border-bottom: 1px solid var(--line); background: var(--head); }
.blk .kind { font-size: .75rem; color: var(--muted); border: 1px solid var(--line); border-radius: 999px; padding: 0 .5rem; }
.blk .src { color: var(--muted); user-select: all; cursor: copy; margin-left: auto; }
.body { padding: .3rem .9rem .5rem; max-width: 72ch; overflow-wrap: anywhere; }
.body[hidden] { display: none; }
.body p, .body li { white-space: pre-line; }
.body p { margin: .6rem 0; }
.body ul, .body ol { padding-left: 1.4rem; }
.body pre { background: var(--bg); border: 1px solid var(--line); border-radius: 6px; padding: .6rem .8rem; overflow: auto; max-width: none; white-space: pre-wrap; }
.body code { background: var(--head); border-radius: 4px; padding: .05em .3em; }
.body pre code { background: none; padding: 0; }
.alt-when { margin: .5rem 0 0; font-size: .75rem; color: var(--muted); font-family: ui-monospace, monospace; }
.v { background: var(--v-bg); color: var(--v-fg); border-radius: 3px; padding: 0 .15em; }
details.vars { position: fixed; top: .75rem; right: .75rem; z-index: 10; width: min(22rem, calc(100vw - 1.5rem)); background: var(--bg); border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 4px 18px rgb(0 0 0 / .15); }
details.vars:not([open]) { width: auto; }
details.vars summary { cursor: pointer; padding: .4rem .8rem; font-weight: 600; font-size: .9rem; }
.vars-body { max-height: calc(100vh - 5rem); overflow: auto; padding: 0 .8rem .8rem; }
.vars fieldset { border: 0; border-top: 1px solid var(--line); margin: .4rem 0 0; padding: .3rem 0 0; }
.vars legend { font-size: .72rem; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); padding-right: .4rem; }
.vars label { display: block; margin: .3rem 0; font-size: .8rem; }
.vars label span { display: block; color: var(--muted); }
.vars input, .vars select { width: 100%; padding: .25rem .4rem; border: 1px solid var(--line); border-radius: 5px; background: var(--bg); color: inherit; font: inherit; font-size: .85rem; }
@media (max-width: 860px) {
  body { grid-template-columns: minmax(0, 1fr); }
  aside { position: static; height: auto; border-right: 0; border-bottom: 1px solid var(--line); }
  details.vars { position: static; width: auto; margin: 1rem; }
}
@media print {
  body { display: block; font-size: 11pt; }
  aside, details.vars, #filter { display: none; }
  .matrix-wrap { max-height: none; overflow: visible; }
  .blk { break-inside: avoid; }
  .v { background: none; color: inherit; }
}
`;
