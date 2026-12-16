import { chatSection, turnSection } from "./chat-sections";
import { writeFixtures } from "./fixtures";
import { helperSection, jevSection } from "./helper-sections";
import { SETTING_SWITCHES } from "./providers";
import { apiSection, businessSection, taskSection } from "./task-sections";
import { TOKEN_NOTE } from "./tokens";
import { skillSection, toolSection } from "./tool-sections";
import type { BlockAlt, Doc, DocSwitch } from "./types";
import { DOC_VARS } from "./vars";

const SWITCHES: readonly DocSwitch[] = [
  {
    key: "gender",
    label: "Bot's gender (Russian only)",
    options: [
      { label: "Male", value: "male" },
      { label: "Female", value: "female" },
    ],
  },
  {
    key: "language",
    label: "Bot language",
    options: [
      { label: "Русский", value: "ru" },
      { label: "English", value: "en" },
    ],
  },
];

/** Every prompt the bot can send, built by the real builders. */
export const buildDoc = (input: { commit: string; now: Date }): Doc => {
  const fixtures = writeFixtures();
  const alts = new Map<string, readonly BlockAlt[]>();
  return {
    commit: input.commit,
    generatedAt: input.now.toISOString(),
    sections: [
      chatSection(fixtures, alts),
      turnSection(fixtures, alts),
      taskSection(fixtures, alts),
      apiSection(fixtures, alts),
      businessSection(fixtures, alts),
      toolSection(),
      skillSection(),
      helperSection(),
      jevSection(),
    ],
    switches: [...SWITCHES, ...SETTING_SWITCHES],
    tokenNote: TOKEN_NOTE,
    vars: DOC_VARS,
  };
};
