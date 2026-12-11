import type { GroupChat } from "../db";

/** What a message link needs to know about its chat. */
export type LinkableChat = Pick<
  GroupChat,
  "chatId" | "chatType" | "isForum"
> & {
  readonly username?: string;
};

const PRIVATE_PREFIX = "-100";

/**
 * The t.me link pattern of one chat's messages, as Telegram documents it
 * (core.telegram.org/api/links), with `{message_id}` and, in a forum,
 * `{topic_id}` left to fill. Only supergroups and channels have one: a
 * private one opens for members only, and a basic group has none at all.
 */
export const messageLink = (chat: LinkableChat): string | undefined => {
  if (chat.chatType !== "supergroup" && chat.chatType !== "channel") {
    return undefined;
  }
  const topic = chat.isForum ? "{topic_id}/" : "";
  if (chat.username !== undefined && chat.username.length > 0) {
    return `https://t.me/${chat.username}/${topic}{message_id}`;
  }
  const id = String(chat.chatId);
  return id.startsWith(PRIVATE_PREFIX)
    ? `https://t.me/c/${id.slice(PRIVATE_PREFIX.length)}/${topic}{message_id}`
    : undefined;
};
