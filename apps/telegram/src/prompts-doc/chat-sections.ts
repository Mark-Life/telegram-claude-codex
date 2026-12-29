import { continuationPrompt, voiceAudioText } from "@workspace/agent/prompts";

import { currentMessageLine, groupMemoryText } from "../access/group-log";
import type { GroupRunChat } from "../access/group-log";
import { runAccessFor } from "../access/run-access";
import { chatPostsBlock } from "../chat-posts";
import {
  burstPrompt,
  forwardHeader,
  voiceForwardBody,
} from "../handlers/forward-burst";
import { replyContextBlock } from "../handlers/helpers";
import {
  carriedPrompt,
  groupRequest,
  planApprovedPrompt,
  planExecutePrompt,
  planFeedbackPrompt,
  reminderBlock,
  reminderPageLine,
  withCurrentRequest,
} from "../handlers/turn-blocks";
import { describeSavedUpload } from "../handlers/uploads";
import { currentLanguage } from "../i18n";
import type { Fixtures } from "./fixtures";
import { plain, runSection, USER_MESSAGE } from "./section";
import type { Labelled } from "./section";
import type { Piece } from "./segment";
import type { BlockAlt, DocSection } from "./types";
import { FIXTURE_TIME, NUMBER_SAMPLES, token } from "./vars";

const OWNER = runAccessFor({ surface: "private", tier: "owner" }).agent;

const GROUP_CHAT: GroupRunChat = {
  chatId: NUMBER_SAMPLES.chatId,
  chatType: "supergroup",
  isForum: false,
  title: token("chatTitle"),
};

const groupPrompt = (fromOwner: boolean) => () => {
  const memory: Piece = {
    kind: "groupText",
    text: groupMemoryText({
      chat: GROUP_CHAT,
      facts: [{ content: token("messageText"), id: 3, kind: "family" }],
      ownerId: NUMBER_SAMPLES.userId,
      span: { count: 120, firstAt: FIXTURE_TIME },
      stored: [
        {
          chatId: NUMBER_SAMPLES.chatId,
          createdAt: FIXTURE_TIME,
          from: token("senderName"),
          messageId: 501,
          senderId: NUMBER_SAMPLES.peerUserId,
          text: token("messageText"),
        },
      ],
    }),
  };
  const current: Piece = {
    kind: "currentMessage",
    text: currentMessageLine({
      chat: GROUP_CHAT,
      fromOwner,
      messageId: 502,
    }),
  };
  return {
    pieces: [memory, current, USER_MESSAGE],
    text: groupRequest({
      current: current.text,
      memory: memory.text,
      request: USER_MESSAGE.text,
    }),
  };
};

const chat = (
  id: string,
  label: string,
  input: Parameters<typeof runAccessFor>[0],
  extra: Partial<Labelled["scenario"]> = {}
): Labelled => ({
  id,
  label,
  scenario: {
    access: runAccessFor(input).agent,
    prompt: plain(USER_MESSAGE),
    tier:
      input.tier === "owner" || input.tier === "executor"
        ? input.tier
        : "other",
    waitForBackground: true,
    ...extra,
  },
});

export const chatSection = (
  fixtures: Fixtures,
  alts: ReadonlyMap<string, readonly BlockAlt[]>
): DocSection =>
  runSection({
    alts,
    fixtures,
    id: "chat",
    intro:
      "A message in a chat with the bot. Access comes from `runAccessFor` (who wrote, and where), narrowed to what each provider can wire (`narrowAccess`). Every run is told who it is; only operator runs (owner, executor) get the skills, rules and file blocks. The user message is the plain text here; the per-turn blocks section shows what can wrap it.",
    scenarios: [
      chat("owner", "Owner, private chat", {
        surface: "private",
        tier: "owner",
      }),
      chat("executor", "Executor, private chat", {
        surface: "private",
        tier: "executor",
      }),
      chat("member", "Member, private chat", {
        surface: "private",
        tier: "member",
      }),
      chat("guest", "Guest, private chat", {
        surface: "private",
        tier: "guest",
      }),
      chat(
        "ws-owner",
        "Owner, workspace forum topic",
        { surface: "workspace", tier: "owner" },
        { threadId: NUMBER_SAMPLES.threadId }
      ),
      chat(
        "ws-executor",
        "Executor, workspace forum topic",
        { surface: "workspace", tier: "executor" },
        { threadId: NUMBER_SAMPLES.threadId }
      ),
      chat(
        "group",
        "Group (any sender)",
        { surface: "group", tier: "guest" },
        { glue: "groupRequest", prompt: groupPrompt(false), tier: "other" }
      ),
      chat(
        "group-exec",
        "Group raised to executor",
        { groupAccess: "executor", surface: "group", tier: "guest" },
        { glue: "groupRequest", prompt: groupPrompt(false), tier: "other" }
      ),
      chat(
        "group-owner",
        "Owner, group raised to owner",
        { groupAccess: "owner", surface: "group", tier: "owner" },
        { glue: "groupRequest", prompt: groupPrompt(true) }
      ),
    ],
    title: "Chat runs",
  });

const REMINDER = {
  dueAt: FIXTURE_TIME,
  id: 12,
  text: token("messageText"),
  timezone: token("timeZone"),
};

const reminders = (): Piece => ({
  kind: "reminders",
  text: reminderBlock({
    intent: true,
    linked: REMINDER,
    page: [
      reminderPageLine({ id: 12, index: 0, reminder: REMINDER }),
      reminderPageLine({ id: 9, index: 1, reminder: undefined }),
    ].join("\n"),
  }),
});

const upload = (): Piece => ({
  kind: "upload",
  text: describeSavedUpload({
    absolutePath: `${token("workDir")}/uploads/report.pdf`,
    chatId: NUMBER_SAMPLES.chatId,
    kind: "document",
    messageId: 77,
    originalFilename: "report.pdf",
    textPath: `${token("workDir")}/uploads/report.pdf.txt`,
    threadId: null,
    userId: NUMBER_SAMPLES.userId,
  }),
});

const forwards = () => {
  const first: Piece = {
    kind: "forwardHeader",
    text: forwardHeader({
      from: token("senderName"),
      sentAt: token("dateTime"),
    }),
  };
  const voice: Piece = {
    kind: "voiceForward",
    text: voiceForwardBody(token("messageText")),
  };
  return {
    pieces: [first, voice, USER_MESSAGE],
    text: burstPrompt({
      forwards: 2,
      parts: [
        `${first.text}\n${voice.text}`,
        `${first.text}\n${USER_MESSAGE.text}`,
      ],
    }),
  };
};

const MINUTE_MS = 60_000;

const PENDING = {
  tasks: [{ description: token("taskPrompt"), type: "Bash" }],
  wakeup: { prompt: token("taskPrompt"), scheduledFor: FIXTURE_TIME },
  workflows: [
    {
      name: "digest",
      runId: "wf_123",
      scriptPath: `${token("workDir")}/digest.js`,
    },
  ],
};

const turn = (
  id: string,
  label: string,
  prompt: Labelled["scenario"]["prompt"]
): Labelled => ({
  id,
  label,
  scenario: {
    access: OWNER,
    prompt,
    providers: ["claude"],
    turnOnly: true,
    waitForBackground: true,
  },
});

const single = (build: () => Piece) => () => {
  const piece = build();
  return { pieces: [piece], text: piece.text };
};

export const turnSection = (
  fixtures: Fixtures,
  alts: ReadonlyMap<string, readonly BlockAlt[]>
): DocSection =>
  runSection({
    alts,
    fixtures,
    id: "turn",
    intro:
      "What the bot puts around a message before the run sees it. Shown on the owner's private chat with Claude; the same wrappers reach every provider's user turn. The routing block (owner, user and, for an operator, the chat) opens every turn.",
    scenarios: [
      turn("reminders", "Reminder request", () => {
        const block = reminders();
        return {
          pieces: [block, USER_MESSAGE],
          text: withCurrentRequest(block.text, USER_MESSAGE.text),
        };
      }),
      turn("reply", "Reply to a message", () => {
        const block: Piece = {
          kind: "replyContext",
          text: replyContextBlock({
            repliedAttachment: undefined,
            replyText: token("messageText"),
          }),
        };
        return {
          pieces: [block, USER_MESSAGE],
          text: `${block.text}\n\n${USER_MESSAGE.text}`,
        };
      }),
      turn("posts", "After a task's report", () => {
        const block: Piece = {
          kind: "chatPosts",
          text: chatPostsBlock([
            {
              messageId: 90,
              name: token("taskTitle"),
              postedAt: FIXTURE_TIME,
              source: "task",
              text: token("messageText"),
            },
          ]),
        };
        return {
          pieces: [block, USER_MESSAGE],
          text: `${block.text}\n\n${USER_MESSAGE.text}`,
        };
      }),
      turn("upload", "PDF attachment", () => plain(USER_MESSAGE, upload())()),
      turn("voice", "Voice note, model with audio (Codex)", () =>
        plain(USER_MESSAGE, {
          kind: "voiceAudio",
          text: voiceAudioText(currentLanguage(), true),
        })()
      ),
      turn("forwards", "Forwarded messages", forwards),
      turn("carried", "New message after a parked run", () => {
        const carried: Piece = {
          kind: "continuation",
          text: continuationPrompt(
            PENDING,
            FIXTURE_TIME - MINUTE_MS,
            currentLanguage()
          ),
        };
        return {
          pieces: [carried, USER_MESSAGE],
          text: carriedPrompt({
            carried: carried.text,
            prompt: USER_MESSAGE.text,
          }),
        };
      }),
      turn(
        "restart",
        "Resumed after a restart",
        single(() => ({
          kind: "continuation",
          text: continuationPrompt(
            PENDING,
            FIXTURE_TIME + MINUTE_MS,
            currentLanguage()
          ),
        }))
      ),
      turn(
        "plan-feedback",
        "Plan feedback",
        single(() => ({
          kind: "planFeedback",
          text: planFeedbackPrompt(token("userMessage")),
        }))
      ),
      turn(
        "plan-execute",
        "Plan approved, new session",
        single(() => ({
          kind: "planExecute",
          text: planExecutePrompt(token("taskPrompt")),
        }))
      ),
      turn("plan-resume", "Plan approved, same session", () => ({
        pieces: [{ kind: "planApproved", text: planApprovedPrompt() }],
        text: planApprovedPrompt(),
      })),
    ],
    title: "Per-turn blocks",
  });
