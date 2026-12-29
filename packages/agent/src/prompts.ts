/**
 * Every builder of text a model receives, in one place, for the prompts
 * document (`bun run prompts:html`), so the page renders what runs.
 */
export { narrowAccess } from "./access-narrow";
export { addressRequest } from "./address-judge";
export {
  BOT_SKILLS,
  botSkillFile,
  botSkillsFor,
  isOperatorRun,
} from "./bot-skills";
export { continuationPrompt } from "./claude-background";
export { CLAUDE_CAPABILITIES, claudePrompt } from "./claude-options";
export { seedInput, SUMMARY_PROMPT } from "./codex-compact";
export { buildFormatPrompt } from "./codex-format";
export { buildJudgePrompt } from "./codex-judge";
export {
  CODEX_CAPABILITIES,
  buildCodexPrompt,
  COMPACT_SEED_OPENER,
} from "./codex-thread";
export { buildTopicTitlePrompt } from "./codex-topic-title";
export { routeRequest } from "./model-router";
export { isNativeRun } from "./native-setup";
export { PI_CAPABILITIES } from "./pi";
export { piPrompt } from "./pi-prompt";
export { voiceAudioText } from "./prompt-copy/run";
export { reminderIntentRequest } from "./reminder-intent";
export {
  apiInputPrompt,
  apiRunPrompt,
  boundTaskPrompt,
  OPENERS,
  silentTaskPrompt,
  taskWaitPrompt,
} from "./run-prompt";
export { taskVerdictRequest } from "./task-verdict";
export { HELPER_INSTRUCTIONS } from "./types";
