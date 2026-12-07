import { afterEach, describe, expect, test } from "bun:test";

import { DEFAULT_LANGUAGE, switchLanguage } from "../i18n";
import { voiceOffReply } from "./voice-off";

describe("voiceOffReply", () => {
  afterEach(() => {
    switchLanguage(DEFAULT_LANGUAGE);
  });

  test("tells the owner transcription is off and how to turn it on", () => {
    switchLanguage("ru");
    const reply = voiceOffReply({ surface: "private", tier: "owner" });
    expect(reply).toContain("Расшифровка голосовых выключена");
    expect(reply).toContain("GROQ_API_KEY");
  });

  test("does the same in English", () => {
    switchLanguage("en");
    const reply = voiceOffReply({ surface: "workspace", tier: "owner" });
    expect(reply).toContain("Voice transcription is off");
    expect(reply).toContain("GROQ_API_KEY");
  });

  test("asks anyone else for text, with no setup detail", () => {
    switchLanguage("ru");
    const reply = voiceOffReply({ surface: "private", tier: "guest" });
    expect(reply).toContain("не расшифровываются");
    expect(reply).not.toContain("GROQ_API_KEY");
  });

  test("stays silent in a group", () => {
    expect(voiceOffReply({ surface: "group", tier: "owner" })).toBeNull();
  });
});
