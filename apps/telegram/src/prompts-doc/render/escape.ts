const ENTITIES = new Map([
  ['"', "&quot;"],
  ["&", "&amp;"],
  ["'", "&#39;"],
  ["<", "&lt;"],
  [">", "&gt;"],
]);

export const esc = (text: string) =>
  text.replaceAll(/["&'<>]/gu, (char) => ENTITIES.get(char) ?? char);

export const slug = (text: string) => text.replaceAll(/[^\w-]+/gu, "-");
