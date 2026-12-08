import { accessOf } from "../access/context";
import type { BotContext } from "../access/context";
import { listRecentGroupFiles } from "../db/bridge";
import { logError } from "../log";
import { threadIdOf } from "../telegram/route";
import type { HandlerDeps } from "./deps";
import { groupFileOf, groupFilesPrompt } from "./group-uploads";
import type { FilesPrompt, GroupUpload } from "./group-uploads";

/**
 * Screenshots sent with no words, then a question in a message of its own:
 * the answer to that question reaches back for them. Only the sender's own
 * files, in the same chat and topic, sent after the bot last answered there
 * and at most `RECENT_FILES_WINDOW_MS` before the question.
 */

const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const RECENT_FILES_WINDOW_MINUTES = 10;

/** How long before an answered message its sender's files still count. */
export const RECENT_FILES_WINDOW_MS = RECENT_FILES_WINDOW_MINUTES * MINUTE_MS;

/** The most earlier files one answer takes, the newest kept. */
export const RECENT_FILES_MAX = 10;

/** What the run reads ahead of the files it was not sent with the message. */
const RECENT_FILES_HEADER =
  "[Files the sender posted in this chat just before this message]";

/**
 * Whether an answered group message reaches back for earlier files: only
 * when it carries no upload of its own and replies to no file. A voice
 * note's own file is its words, so a voice question reaches back too.
 */
export const reachesForRecentFiles = (input: {
  replied?: Parameters<typeof groupFileOf>[0];
  upload?: GroupUpload;
}) =>
  input.upload === undefined &&
  (input.replied === undefined || groupFileOf(input.replied) === undefined);

/**
 * The files the sender of an answered group message posted just before it,
 * as the run reads them, through the same download path as files sent with
 * the message (`spent` is the inline budget the message already took).
 * Undefined outside a group, for a message that does not reach back, when
 * there are none, or when the look-up failed: the answer is already charged
 * and goes without them.
 */
export const recentFilesRequest = async (
  deps: Pick<HandlerDeps, "botId" | "projectsDir" | "token">,
  ctx: BotContext,
  input: { spent: number; upload?: GroupUpload }
): Promise<FilesPrompt | undefined> => {
  const message = ctx.msg;
  const chatId = ctx.chat?.id;
  const senderId = ctx.from?.id;
  if (
    accessOf(ctx).surface !== "group" ||
    message === undefined ||
    chatId === undefined ||
    senderId === undefined ||
    !reachesForRecentFiles({
      replied: message.reply_to_message,
      upload: input.upload,
    })
  ) {
    return undefined;
  }
  try {
    const files = await listRecentGroupFiles({
      botId: deps.botId,
      chatId,
      limit: RECENT_FILES_MAX,
      messageId: message.message_id,
      senderId,
      since: message.date * SECOND_MS - RECENT_FILES_WINDOW_MS,
      threadId: threadIdOf(ctx) ?? undefined,
    });
    if (files.length === 0) {
      return undefined;
    }
    const attached = await groupFilesPrompt(deps, ctx, files, input.spent);
    return {
      images: attached.images,
      text: `${RECENT_FILES_HEADER}\n${attached.text}`,
    };
  } catch (error) {
    logError("Recent group files error", error);
    return undefined;
  }
};
