import type { RunImage } from "@workspace/agent/types";
import type { Message } from "grammy/types";

import type { BotContext } from "../access/context";
import type { GroupFileKind, GroupMessageFile } from "../db";
import { logError } from "../log";
import type { HandlerDeps } from "./deps";
import { logRejection } from "./helpers";
import {
  canOpenFiles,
  describeSavedUpload,
  inlineImage,
  inlineTypeOf,
  saveUploadedFile,
  withinDownloadCap,
} from "./uploads";

/**
 * Files sent in a group: photos, documents, GIFs, videos, video notes and
 * audio (a voice note goes through transcription, its file recorded the same
 * way). A file alone is not a request: it is recorded beside the group's
 * text, with a marker in place of its bytes, and downloaded only once the
 * message carrying it, a message replying to it, or its sender's next
 * question is answered. One with no caption is answered only as a reply to
 * the bot, which addresses it as a typed reply would. An album arrives as one
 * update per item with the caption on one of them, so its items are gathered
 * first and the album is judged once, as one message.
 */

/**
 * One file of a group message, as Telegram names it: its weight when
 * Telegram says, and its type, an image document shown inline.
 */
export type GroupFile = GroupMessageFile;

/** The name a file is saved under when Telegram gives it none. */
const fallbackName = (
  kind: GroupFileKind,
  messageId: number,
  mimeType?: string
) => {
  const subtype = mimeType?.split("/")[1];
  const extension = {
    animation: ".mp4",
    audio: subtype === undefined ? "" : `.${subtype}`,
    document: "",
    photo: ".jpg",
    video: ".mp4",
    video_note: ".mp4",
    voice: ".ogg",
  }[kind];
  return `${kind === "document" ? "file" : kind}_${messageId}${extension}`;
};

/** What Telegram says of one file: its id, weight, own name and type. */
interface TelegramFile {
  file_id: string;
  file_name?: string;
  file_size?: number;
  mime_type?: string;
}

/** The one file Telegram attached to a message, with its kind. */
const attachedFile = (
  message: Message
): { file: TelegramFile; kind: GroupFileKind } | undefined => {
  // Telegram sets `document` on a GIF too, so the animation is read first.
  const photo = message.photo?.at(-1);
  const found = [
    ["animation", message.animation],
    ["document", message.document],
    ["video", message.video],
    ["video_note", message.video_note],
    ["audio", message.audio],
    ["voice", message.voice],
    ["photo", photo],
  ] as const;
  for (const [kind, file] of found) {
    if (file !== undefined) {
      return { file, kind };
    }
  }
  return undefined;
};

/** The file a group message carries, if it carries one. */
export const groupFileOf = (message: Message): GroupFile | undefined => {
  const attached = attachedFile(message);
  if (attached === undefined) {
    return undefined;
  }
  const { file, kind } = attached;
  return {
    fileId: file.file_id,
    fileSize: file.file_size,
    filename:
      file.file_name ?? fallbackName(kind, message.message_id, file.mime_type),
    kind,
    messageId: message.message_id,
    mimeType: file.mime_type,
  };
};

/** How each kind reads in a marker; a named kind lists every file by name. */
const MARKER_LABELS: Readonly<
  Record<GroupFileKind, { label: string; named: boolean }>
> = {
  animation: { label: "gif", named: false },
  audio: { label: "audio", named: true },
  document: { label: "document", named: true },
  photo: { label: "photo", named: false },
  video: { label: "video", named: false },
  video_note: { label: "video note", named: false },
  voice: { label: "voice", named: false },
};

/**
 * What the group's memory and the address judge read in place of the files:
 * `[photo]`, `[photo ×6]`, `[document: a.pdf]`, `[gif]`, `[video ×2]`,
 * `[voice]`, one part per kind, in the order the kinds first appear.
 */
export const groupFilesMarker = (files: readonly GroupFile[]) => {
  const kinds = [...new Set(files.map((file) => file.kind))];
  return kinds
    .flatMap((kind) => {
      const { label, named } = MARKER_LABELS[kind];
      const ofKind = files.filter((file) => file.kind === kind);
      if (named) {
        return ofKind.map((file) => `[${label}: ${file.filename}]`);
      }
      return [
        ofKind.length === 1 ? `[${label}]` : `[${label} ×${ofKind.length}]`,
      ];
    })
    .join(" ");
};

/** What a run reads for files it is not given: it must not promise to look. */
export const unshownFilesLine = (files: readonly GroupFile[]) =>
  `[${groupFilesMarker(files)} attached, which this conversation cannot open: tell the sender you cannot see them]`;

/** What a run reads in place of files, and the images it sees inline. */
export interface FilesPrompt {
  images: readonly RunImage[];
  text: string;
}

/**
 * The base64 one run's images may add up to, so an album of large image
 * documents never makes a request a provider refuses whole.
 */
const INLINE_TOTAL_MAX_MB = 20;
const BYTES_PER_KB = 1024;
const BYTES_PER_MB = BYTES_PER_KB * BYTES_PER_KB;
const INLINE_TOTAL_MAX_BASE64 = INLINE_TOTAL_MAX_MB * BYTES_PER_MB;

/**
 * What the run reads where the files would be. When this conversation can
 * open files: a block per saved file. When it cannot: its images inline, read
 * by the bot outside the sandbox, up to the run's total (`spent` already
 * taken, by a replied image). Whatever is left out, a file too large to
 * fetch or one whose download failed included, gets one line saying it
 * cannot be opened: the run never promises to look at a file it cannot see,
 * the answer already charged for still goes, and so do the other files.
 */
export const groupFilesPrompt = async (
  deps: Pick<HandlerDeps, "projectsDir" | "token">,
  ctx: BotContext,
  files: readonly GroupFile[],
  spent = 0
): Promise<FilesPrompt> => {
  const fits = files.filter((file) => withinDownloadCap(file.fileSize));
  const unshown = files.filter((file) => !fits.includes(file));
  const images: RunImage[] = [];
  const blocks: string[] = [];
  const opens = await canOpenFiles(ctx);
  let total = spent;
  for (const file of fits) {
    try {
      if (opens) {
        // oxlint-disable-next-line no-await-in-loop -- downloads stay sequential to bound memory
        const saved = await saveUploadedFile(deps, { ctx, ...file });
        blocks.push(describeSavedUpload(saved));
        continue;
      }
      const mimeType = inlineTypeOf(file);
      const image =
        mimeType === undefined
          ? undefined
          : // oxlint-disable-next-line no-await-in-loop -- one Telegram download at a time
            await inlineImage(deps, { ctx, ...file, mimeType });
      if (
        image === undefined ||
        total + image.data.length > INLINE_TOTAL_MAX_BASE64
      ) {
        unshown.push(file);
      } else {
        total += image.data.length;
        images.push(image);
      }
    } catch (error) {
      logError("Group file download error", error);
      unshown.push(file);
    }
  }
  const lines = [
    ...blocks,
    ...(images.length === 0
      ? []
      : [
          `[${images.length === 1 ? "The image is" : `The ${images.length} images are`} attached to this message]`,
        ]),
    ...(unshown.length === 0 ? [] : [unshownFilesLine(unshown)]),
  ];
  return { images, text: lines.join("\n") };
};

/**
 * How long an album waits for its next item. Longer than the private chat's:
 * a group answers nothing until the album is whole, and an album split by
 * polling lag would be judged without its caption.
 */
const ALBUM_DEBOUNCE_MS = 1200;

/** A group message's files and words, gathered from its updates. */
export interface GroupUpload {
  /** Every item's caption, in arrival order; a document album has several. */
  caption: string;
  files: readonly GroupFile[];
}

/** One album being gathered. */
interface Album {
  captions: string[];
  /** The update the album is answered from: the first captioned, else the first. */
  ctx: BotContext;
  files: GroupFile[];
  settle: () => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Gathers a group's albums by `media_group_id` and hands each over once no
 * item arrived for a moment, as one message. Added synchronously and tracked
 * as pending work from the first item, so two items never open two albums
 * and a shutdown waits for the album instead of dropping it.
 */
export const createGroupAlbums = (input: {
  flush: (ctx: BotContext, upload: GroupUpload) => Promise<void>;
  pendingWork: HandlerDeps["pendingWork"];
}) => {
  const albums = new Map<string, Album>();

  const flushAlbum = (albumId: string) => {
    const album = albums.get(albumId);
    albums.delete(albumId);
    if (album === undefined) {
      return;
    }
    input
      .flush(album.ctx, {
        caption: album.captions.join("\n\n"),
        files: album.files,
      })
      .catch(logRejection("group album"))
      .finally(album.settle);
  };

  const schedule = (albumId: string) =>
    setTimeout(() => {
      flushAlbum(albumId);
    }, ALBUM_DEBOUNCE_MS);

  return {
    /** Add one item and its file. */
    add: (ctx: BotContext, albumId: string, file: GroupFile) => {
      const caption = ctx.message?.caption?.trim() ?? "";
      const album = albums.get(albumId);
      if (album === undefined) {
        const settled = Promise.withResolvers<undefined>();
        void input.pendingWork.track(settled.promise);
        albums.set(albumId, {
          captions: caption.length > 0 ? [caption] : [],
          ctx,
          files: [file],
          settle: () => {
            settled.resolve();
          },
          timer: schedule(albumId),
        });
        return;
      }
      clearTimeout(album.timer);
      album.files.push(file);
      if (caption.length > 0) {
        if (album.captions.length === 0) {
          album.ctx = ctx;
        }
        album.captions.push(caption);
      }
      album.timer = schedule(albumId);
    },
  };
};
