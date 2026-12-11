import { ALBUM_ITEM_KIND } from "../db";
import type { GroupMemoryMessage } from "../db";
import {
  groupMessageSpan,
  listGroupFacts,
  listGroupMemory,
  recordGroupMemory,
} from "../db/bridge";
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
    from: message.from,
    messageId,
    ...metadata,
    text: message.text,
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

const renderMessage = (chat: GroupRunChat) => (message: GroupMemoryMessage) => {
  const timestamp = new Date(message.sentAt ?? message.createdAt).toISOString();
  const text =
    message.text.length <= GROUP_MEMORY_MESSAGE_MAX_CHARS
      ? message.text
      : `${message.text.slice(0, GROUP_MEMORY_MESSAGE_MAX_CHARS)}…`;
  return `[message_id=${message.messageId} at=${timestamp}${topicPart(chat, message.threadId)}] ${message.from}: ${text}`;
};

/** The chat's link pattern, once; a forum message outside a topic has none. */
const linksLine = (chat: GroupRunChat) => {
  const pattern = messageLink(chat);
  if (pattern === undefined) {
    return "";
  }
  const plain = chat.isForum
    ? ` (no topic_id: ${messageLink({ ...chat, isForum: false })})`
    : "";
  return `\nLinks: ${pattern}${plain}`;
};

const describeChat = (chat: GroupRunChat) =>
  `Chat: ${chat.title} (type=${chat.chatType}${chat.username === undefined ? "" : ` username=@${chat.username}`})${linksLine(chat)}`;

/** The line that names the message a run answers. */
export const currentMessageLine = (input: {
  chat: GroupRunChat;
  messageId: number;
  threadId?: number;
}) =>
  `[Current message: message_id=${input.messageId}${topicPart(input.chat, input.threadId)}]`;

/** The chat's recent messages and saved facts, for a group agent run. */
export const buildGroupMemoryContext = async (chat: GroupRunChat) => {
  const facts = await listGroupFacts(chat.chatId);
  const [stored, span] = await Promise.all([
    listGroupMemory(chat.chatId, GROUP_MEMORY_MESSAGES),
    groupMessageSpan(chat.chatId),
  ]);
  const lines = stored.map(renderMessage(chat));
  while (lines.length > 0 && lines.join("\n").length > GROUP_MEMORY_MAX_CHARS) {
    lines.shift();
  }
  const kept =
    span.firstAt === undefined
      ? ""
      : ` (the newest ${lines.length} of ${span.count} since ${new Date(span.firstAt).toISOString().slice(0, "YYYY-MM-DD".length)})`;
  const parts = [
    `Recent messages of this group, kept between sessions${kept}.\n${describeChat(chat)}`,
  ];
  if (lines.length > 0) {
    parts.push(lines.join("\n"));
  }
  if (facts.length > 0) {
    parts.push(
      `Saved facts:\n${facts
        .map((fact) => `[fact_id=${fact.id} kind=${fact.kind}] ${fact.content}`)
        .join("\n")}`
    );
  }
  return parts.join("\n\n");
};
