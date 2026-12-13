/**
 * Rough token count with no tokenizer: about 4 characters per token for
 * ASCII text, 2.5 for other scripts (Cyrillic). Written without imports or
 * outer names so the page can run the same function on edited text.
 */
export const estimateTokens = (text: string): number => {
  const asciiEnd = 128;
  const asciiPerToken = 4;
  const otherPerToken = 2.5;
  let ascii = 0;
  let other = 0;
  for (const char of text) {
    if ((char.codePointAt(0) ?? 0) < asciiEnd) {
      ascii += 1;
    } else {
      other += 1;
    }
  }
  return Math.ceil(ascii / asciiPerToken + other / otherPerToken);
};

export const TOKEN_NOTE =
  "Token counts are estimates, not a tokenizer: ASCII characters ÷ 4 plus other characters (Cyrillic) ÷ 2.5, with the sample values in place. Real counts differ by model (Claude, GPT, pi's model) by roughly ±20%. Provider-owned text (Claude Code's own system prompt preset, Codex's base instructions, pi's own prompt) is not ours and not counted.";
