import { apiInputPrompt, boundTaskPrompt } from "@workspace/agent/prompts";

import {
  BUSINESS_ACCESS,
  runAccessFor,
  scheduledAccessFor,
} from "../access/run-access";
import { buildBusinessPrompt } from "../handlers/business-reply";
import { switchLanguage } from "../i18n";
import { promptOf, apiRunAccess } from "../runs/agent-runs";
import { freshPrompt } from "../tasks/prompt-run";
import type { Fixtures } from "./fixtures";
import { BASE_PERSONA } from "./fixtures";
import type { Provider } from "./providers";
import { runSection } from "./section";
import type { Labelled } from "./section";
import type { Piece } from "./segment";
import type { BlockAlt, DocSection } from "./types";
import { FIXTURE_TIME, NUMBER_SAMPLES, token } from "./vars";

const TASK_PROMPT: Piece = { kind: "request", text: token("taskPrompt") };

/** A prompt task's fire, as `freshPrompt` frames it on each provider. */
const fire =
  (task: {
    chatId: number | undefined;
    sessionMode: "own" | "route" | undefined;
  }) =>
  (provider: Provider) => ({
    pieces: [TASK_PROMPT],
    text: freshPrompt({
      prompt: TASK_PROMPT.text,
      task: { ...task, title: token("taskTitle") },
      // Mirrors `runTaskPrompt`: only Claude on full access waits on background work.
      waits: provider === "claude",
    }),
  });

const task = (
  id: string,
  label: string,
  input: {
    access: Labelled["scenario"]["access"];
    chatId?: number;
    sessionMode?: "own" | "route";
  }
): Labelled => ({
  id,
  label,
  scenario: {
    access: input.access,
    prompt: fire({ chatId: input.chatId, sessionMode: input.sessionMode }),
    waitForBackground: true,
  },
});

const ownerTask = scheduledAccessFor({
  author: "owner",
  holdsAccount: true,
  writer: "owner",
});

export const taskSection = (
  fixtures: Fixtures,
  alts: ReadonlyMap<string, readonly BlockAlt[]>
): DocSection =>
  runSection({
    alts,
    fixtures,
    id: "tasks",
    intro:
      "A scheduled task's fire. `freshPrompt` frames the payload (or a gated script's prompt, the same text): a silent task (no chat) learns its failure prefix, a fire that may wait learns its schedule brings the next run, and a task with its own session is framed so a later reader can tell it from a person. A `route` task fires into a chat's conversation as that chat's run, framed the same way. Access comes from `scheduledAccessFor`.",
    scenarios: [
      task("chat", "Owner task, posts to a chat", {
        access: ownerTask,
        chatId: NUMBER_SAMPLES.chatId,
      }),
      task("silent", "Owner task, silent", { access: ownerTask }),
      task("own", "Owner task, own session", {
        access: { ...ownerTask, persistSession: true },
        chatId: NUMBER_SAMPLES.chatId,
        sessionMode: "own",
      }),
      task("executor", "Executor task", {
        access: scheduledAccessFor({
          author: "executor",
          holdsAccount: true,
          writer: "executor",
        }),
        chatId: NUMBER_SAMPLES.chatId,
      }),
      {
        id: "route",
        label: "Route task, fired into a chat",
        scenario: {
          access: runAccessFor({ surface: "private", tier: "owner" }).agent,
          prompt: () => ({
            pieces: [TASK_PROMPT],
            text: boundTaskPrompt({
              prompt: TASK_PROMPT.text,
              title: token("taskTitle"),
            }),
          }),
          waitForBackground: true,
        },
      },
    ],
    title: "Scheduled tasks",
  });

const API_PROMPT: Piece = { kind: "request", text: token("userMessage") };

const api = (
  id: string,
  label: string,
  input: {
    deliver: "agent" | "always" | "never";
    input?: string;
    profile: "full" | "guest";
  }
): Labelled => ({
  id,
  label,
  scenario: {
    access: apiRunAccess({ profile: input.profile }, "owner").access,
    accountModes: ["confirm"],
    prompt: () => ({
      pieces: [
        API_PROMPT,
        ...(input.input === undefined
          ? []
          : [{ kind: "apiInput", text: apiInputPrompt(input.input) } as const]),
      ],
      text: promptOf(
        { deliver: input.deliver, input: input.input, prompt: API_PROMPT.text },
        token("apiKeyName")
      ),
    }),
    waitForBackground: false,
  },
});

export const apiSection = (
  fixtures: Fixtures,
  alts: ReadonlyMap<string, readonly BlockAlt[]>
): DocSection =>
  runSection({
    alts,
    fixtures,
    id: "api",
    intro:
      "A run a program starts over the HTTP API (`POST /runs`), as the key holder's private chat would run it (`full`) or as a guest (`guest`). Account writes always wait for the owner's button. Shown for an owner's key.",
    scenarios: [
      api("agent", "API, the run decides delivery", {
        deliver: "agent",
        profile: "full",
      }),
      api("always", "API, always delivered", {
        deliver: "always",
        profile: "full",
      }),
      api("never", "API, never delivered, with input", {
        deliver: "never",
        input: token("apiInput"),
        profile: "full",
      }),
      api("guest", "API, guest profile", {
        deliver: "never",
        input: token("apiInput"),
        profile: "guest",
      }),
    ],
    title: "HTTP API runs",
  });

const businessText = () =>
  buildBusinessPrompt({
    callName: BASE_PERSONA.callName,
    context: [
      {
        businessConnectionId: "conn",
        chatId: NUMBER_SAMPLES.chatId,
        ingestedAt: FIXTURE_TIME,
        kind: "text",
        messageId: 1,
        senderName: token("peerName"),
        senderRole: "peer",
        sentAt: FIXTURE_TIME,
        text: token("messageText"),
        transcriptStatus: "none",
      },
    ],
    request: token("userMessage"),
  });

/** The business prompt in each bot language: it names the answer's language. */
export const businessAlts = (): readonly BlockAlt[] =>
  (["ru", "en"] as const).map((language) => {
    switchLanguage(language);
    const text = businessText();
    switchLanguage("ru");
    return { text, when: { language } };
  });

export const businessSection = (
  fixtures: Fixtures,
  alts: ReadonlyMap<string, readonly BlockAlt[]>
): DocSection => {
  const piece: Piece = { kind: "business", text: businessText() };
  return runSection({
    alts,
    fixtures,
    id: "business",
    intro:
      "The owner addresses the bot by name inside a Telegram Business chat with another person. A light, read-only run with web search writes a ready-to-send answer. The prompt names the bot language (`promptLanguage`): switch it in the panel.",
    scenarios: [
      {
        id: "reply",
        label: "Business reply",
        scenario: {
          access: BUSINESS_ACCESS,
          prompt: () => ({ pieces: [piece], text: piece.text }),
          waitForBackground: false,
        },
      },
    ],
    title: "Business replies",
  });
};
