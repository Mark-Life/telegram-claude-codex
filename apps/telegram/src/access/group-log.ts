import { ALBUM_ITEM_KIND } from "../db";
import type { GroupMemoryMessage } from "../db";
import {
  groupMessageSpan,
  listGroupFacts,
  listGroupMemory,
  recordGroupMemory,
} from "../db/bridge";
import { promptCopy } from "../i18n";
import { messageLink } from "./group-links";
import type { LinkableChat } from "./group-links";

/**
 * The last few messages of each group chat for the address judge, plus a
 * durable per-chat ledger used as the group's private fact-sheet source.
 */

/** One line of group chat: who said it and what they said. */
export interface GroupMessage {
  from: string;
  text: string;
}

/** What follows the owner's name and current message, so a run tells them apart. */
export const OWNER_MARK = "★";

const markOf = (owner: boolean) => (owner ? ` ${OWNER_MARK}` : "");

/** Words a member wrote, with any mark taken out: only the bot adds it. */
export const unmarked = (text: string) => text.replaceAll(OWNER_MARK, "");

const LINE_BREAK = /\r\n|[\n\r\u0085\u2028\u2029]/gu;

/**
 * Words a member wrote, as they stand inside the memory block: no mark, and
 * every further line indented, so none reads as a message line or a marker
 * of the bot's own.
 */
const quoted = (text: string) =>
  unmarked(text).trim().replaceAll(LINE_BREAK, "\n  ");

/** A name on one line, without the mark. */
const nameLine = (name: string) =>
  unmarked(name).replaceAll(LINE_BREAK, " ").trim();

/** How many messages of context the judge is given. */
export const GROUP_CONTEXT_SIZE = 10;

const logs = new Map<number, GroupMessage[]>();

/**
 * Append one message to a group's ring buffer, dropping the oldest, and
 * persist it. The ring is updated before the first await, so the judge sees
 * the message at once whatever the db does.
 */
export const recordGroupMessage = async (
  chatId: number,
  messageId: number,
  message: GroupMessage,
  metadata: Omit<
    GroupMemoryMessage,
    "chatId" | "createdAt" | "from" | "messageId" | "text"
  > = {}
) => {
  const log = logs.get(chatId) ?? [];
  log.push(message);
  if (log.length > GROUP_CONTEXT_SIZE) {
    log.splice(0, log.length - GROUP_CONTEXT_SIZE);
  }
  logs.set(chatId, log);
  await recordGroupMemory({
    chatId,
    createdAt: Date.now(),
    from: unmarked(message.from),
    messageId,
    ...metadata,
    text: unmarked(message.text),
  });
};

/**
 * Persist an album item beside its album's message, for its file alone; the
 * judge's ring never sees it.
 */
export const recordGroupAlbumItem = async (
  message: Omit<GroupMemoryMessage, "createdAt" | "kind">
) => {
  await recordGroupMemory({
    ...message,
    createdAt: Date.now(),
    from: unmarked(message.from),
    kind: ALBUM_ITEM_KIND,
  });
};

/** A group's recent messages, oldest first. */
export const recentGroupMessages = (chatId: number): readonly GroupMessage[] =>
  logs.get(chatId) ?? [];

/** Forget a group's context (the bot left it, or a test needs a clean slate). */
export const clearGroupLog = (chatId: number) => {
  logs.delete(chatId);
};

const GROUP_MEMORY_MESSAGES = 30;
const GROUP_MEMORY_MAX_CHARS = 12_000;
const GROUP_MEMORY_MESSAGE_MAX_CHARS = 1500;

/** The chat a group run answers in, as its memory block names it. */
export type GroupRunChat = LinkableChat & { readonly title: string };

/** ` topic_id=N` for a message in a forum topic, else nothing. */
const topicPart = (chat: GroupRunChat, threadId: number | undefined) =>
  chat.isForum && threadId !== undefined ? ` topic_id=${threadId}` : "";

/** One stored message as a run reads it, the owner's marked. */
export const renderGroupMessage =
  (input: { chat: GroupRunChat; ownerId: number }) =>
  (message: GroupMemoryMessage) => {
    const timestamp = new Date(
      message.sentAt ?? message.createdAt
    ).toISOString();
    const full = quoted(message.text);
    const text =
      full.length <= GROUP_MEMORY_MESSAGE_MAX_CHARS
        ? full
        : `${full.slice(0, GROUP_MEMORY_MESSAGE_MAX_CHARS)}…`;
    const mark = markOf(message.senderId === input.ownerId);
    const sender =
      message.senderId === undefined ? "" : ` sender_id=${message.senderId}`;
    return `[message_id=${message.messageId} at=${timestamp}${topicPart(input.chat, message.threadId)}${sender}] ${nameLine(message.from)}${mark}: ${text}`;
  };

/** The chat's link pattern, once; a forum message outside a topic has none. */
const linksLine = (chat: GroupRunChat) => {
  const pattern = messageLink(chat);
  if (pattern === undefined) {
    return "";
  }
  const copy = promptCopy().group;
  const plain = chat.isForum
    ? ` (${copy.noTopic}: ${messageLink({ ...chat, isForum: false })})`
    : "";
  return `\n${copy.links}: ${pattern}${plain}`;
};

const describeChat = (chat: GroupRunChat) =>
  `${promptCopy().group.chat}: ${nameLine(chat.title)} (type=${chat.chatType}${chat.username === undefined ? "" : ` username=@${chat.username}`})${linksLine(chat)}`;

/** The line that names the message a run answers. */
export const currentMessageLine = (input: {
  chat: GroupRunChat;
  fromOwner: boolean;
  messageId: number;
  threadId?: number;
}) =>
  `[${promptCopy().currentMessage}: message_id=${input.messageId}${topicPart(input.chat, input.threadId)}${markOf(input.fromOwner)}]`;

/** What a group run's memory block is built from, as the db returns it. */
export interface GroupMemoryRows {
  readonly facts: readonly { content: string; id: number; kind: string }[];
  readonly span: { count: number; firstAt?: number };
  readonly stored: readonly GroupMemoryMessage[];
}

/** The chat's recent messages and saved facts, as a group run reads them. */
export const groupMemoryText = (
  input: { chat: GroupRunChat; ownerId: number } & GroupMemoryRows
) => {
  const { chat, facts, span } = input;
  const filesLine = input.stored.some((message) => message.file !== undefined)
    ? `\n${promptCopy().group.fileMarks}`
    : "";
  const lines = input.stored.map(renderGroupMessage(input));
  while (lines.length > 0 && lines.join("\n").length > GROUP_MEMORY_MAX_CHARS) {
    lines.shift();
  }
  const copy = promptCopy().group;
  const kept =
    span.firstAt === undefined
      ? ""
      : copy.kept(
          lines.length,
          span.count,
          new Date(span.firstAt).toISOString().slice(0, "YYYY-MM-DD".length)
        );
  const parts = [
    `${copy.recent}${kept}.\n${describeChat(chat)}\n${copy.ownerMark(OWNER_MARK, input.ownerId)}${filesLine}`,
  ];
  if (lines.length > 0) {
    parts.push(lines.join("\n"));
  }
  if (facts.length > 0) {
    parts.push(
      `${copy.facts}\n${facts
        .map(
          (fact) =>
            `[fact_id=${fact.id} kind=${nameLine(fact.kind)}] ${quoted(fact.content)}`
        )
        .join("\n")}`
    );
  }
  return parts.join("\n\n");
};

/** The chat's recent messages and saved facts, for a group agent run. */
export const buildGroupMemoryContext = async (input: {
  chat: GroupRunChat;
  ownerId: number;
}) => {
  const { chatId } = input.chat;
  const [facts, stored, span] = await Promise.all([
    listGroupFacts(chatId),
    listGroupMemory(chatId, GROUP_MEMORY_MESSAGES),
    groupMessageSpan(chatId),
  ]);
  return groupMemoryText({ ...input, facts, span, stored });
};
