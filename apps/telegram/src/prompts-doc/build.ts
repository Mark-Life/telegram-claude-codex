import { claudePrompt, OPENERS } from "@workspace/agent/prompts";
import { OWNER_ACCESS } from "@workspace/agent/types";

import { chatSection, turnSection } from "./chat-sections";
import { PERSONAS, writeFixtures } from "./fixtures";
import { helperSection, jevSection } from "./helper-sections";
import { SETTING_SWITCHES } from "./providers";
import {
  apiSection,
  businessAlts,
  businessSection,
  taskSection,
} from "./task-sections";
import { TOKEN_NOTE } from "./tokens";
import { skillSection, toolSection } from "./tool-sections";
import type { BlockAlt, Doc, DocSwitch } from "./types";
import { DOC_VARS, NUMBER_SAMPLES } from "./vars";

/** The identity block for each persona the switches can pick. */
const identityAlts = (): readonly BlockAlt[] =>
  PERSONAS.map(({ persona, when }) => {
    const { system } = claudePrompt(
      {
        access: OWNER_ACCESS,
        chatId: NUMBER_SAMPLES.chatId,
        persona,
        projectDir: "",
        prompt: "",
        userId: NUMBER_SAMPLES.userId,
      },
      { ownerSettings: {} }
    );
    const text = system
      .split("\n\n")
      .find((part) => part.startsWith(OPENERS.identity));
    if (text === undefined) {
      throw new Error("prompts-doc: no identity block");
    }
    return { text, when };
  });

const SWITCHES: readonly DocSwitch[] = [
  {
    key: "gender",
    label: "Bot's gender",
    options: [
      { label: "Male", value: "male" },
      { label: "Female", value: "female" },
    ],
  },
  {
    key: "owner",
    label: "Owner name",
    options: [
      { label: "Set", value: "set" },
      { label: "Unset", value: "unset" },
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
  const alts = new Map<string, readonly BlockAlt[]>([
    ["business", businessAlts()],
    ["identity", identityAlts()],
  ]);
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
