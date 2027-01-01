import type { RunImage } from "@workspace/agent/types";
import type { Message } from "grammy/types";

import type { BotContext } from "../access/context";
import type { GroupMessageFile } from "../db";
import { listGroupAlbumFiles } from "../db/bridge";
import { logError } from "../log";
import type { HandlerDeps } from "./deps";
import { groupFileOf, groupFilesPrompt } from "./group-uploads";
import {
  canOpenFiles,
  describeSavedUpload,
  inlineImage,
  inlineTypeOf,
  saveUploadedFile,
  withinDownloadCap,
} from "./uploads";

/** What a run reads for a replied image it sees inline. */
const INLINE_REPLIED_IMAGE = "[Its image is attached to this message]";

/** What a run reads for a replied file this conversation cannot open. */
const UNOPENABLE_REPLIED_FILE = "[An attachment this conversation cannot open]";

/** What a run is given for the message another one replies to. */
export interface RepliedFiles {
  files: readonly GroupMessageFile[];
  images: readonly RunImage[];
  text?: string;
}

/**
 * The files of a replied group message: its whole album when the bot recorded
 * it, else the one file Telegram sends with the reply.
 */
const repliedFilesOf = async (
  chatId: number,
  replied: Message
): Promise<readonly GroupMessageFile[]> => {
  const own = groupFileOf(replied);
  if (own === undefined) {
    return [];
  }
  const albumId = replied.media_group_id;
  if (albumId === undefined) {
    return [own];
  }
  try {
    const album = await listGroupAlbumFiles({ albumId, chatId });
    return album.some((file) => file.messageId === own.messageId)
      ? album
      : [own];
  } catch (error) {
    logError("Replied album look-up error", error);
    return [own];
  }
};

/**
 * One replied file, as the run reads it. The answer is already charged, so a
 * file too large to fetch, or one whose download fails, becomes a note rather
 * than an error.
 */
const oneRepliedFile = async (
  deps: Pick<HandlerDeps, "projectsDir" | "token">,
  ctx: BotContext,
  file: GroupMessageFile
): Promise<Omit<RepliedFiles, "files">> => {
  const unopenable = { images: [], text: UNOPENABLE_REPLIED_FILE };
  if (!withinDownloadCap(file.fileSize)) {
    return unopenable;
  }
  try {
    if (await canOpenFiles(ctx)) {
      const saved = await saveUploadedFile(deps, { ctx, ...file });
      return { images: [], text: describeSavedUpload(saved) };
    }
    const mimeType = inlineTypeOf(file);
    const image =
      mimeType === undefined
        ? undefined
        : await inlineImage(deps, { ctx, ...file, mimeType });
    return image === undefined
      ? unopenable
      : { images: [image], text: INLINE_REPLIED_IMAGE };
  } catch (error) {
    logError("Reply attachment download error", error);
    return unopenable;
  }
};

/** A group message's replied files, a whole album included. */
export const groupRepliedFiles = async (
  deps: Pick<HandlerDeps, "projectsDir" | "token">,
  ctx: BotContext,
  replied: Message
): Promise<RepliedFiles> => {
  const files = await repliedFilesOf(replied.chat.id, replied);
  const [first] = files;
  if (first === undefined) {
    return { files, images: [] };
  }
  const shown =
    files.length === 1
      ? await oneRepliedFile(deps, ctx, first)
      : await groupFilesPrompt(deps, ctx, files);
  return { files, ...shown };
};
