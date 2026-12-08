import { Effect, Schema } from "effect";
import type * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { persistence } from "./errors";
import { Millis, OptionalFromNull } from "./schema";

/** Every kind of file a group message can carry, as Telegram names it. */
export const GROUP_FILE_KINDS = [
  "animation",
  "audio",
  "document",
  "photo",
  "video",
  "video_note",
  "voice",
] as const;
export type GroupFileKind = (typeof GROUP_FILE_KINDS)[number];

const isGroupFileKind = (kind: string): kind is GroupFileKind =>
  GROUP_FILE_KINDS.some((known) => known === kind);

/**
 * The kind of an album item recorded beside the album's own message, only to
 * keep its file: that message's marker already counts it, so listing and
 * search leave it out.
 */
export const ALBUM_ITEM_KIND = "album_item";

/** The file one group message carried, as Telegram names it. */
export const GroupMemoryFileSchema = Schema.Struct({
  fileId: Schema.String,
  fileSize: Schema.optional(Schema.Int),
  filename: Schema.String,
  kind: Schema.Literals(GROUP_FILE_KINDS),
  mimeType: Schema.optional(Schema.String),
});
export type GroupMemoryFile = typeof GroupMemoryFileSchema.Type;

/**
 * A `group_messages` row's file columns, each NULL when it carried none. The
 * kind is read as text, so a kind a later build added reads as no file.
 */
export const FileColumns = Schema.Struct({
  fileId: OptionalFromNull(Schema.String),
  fileKind: OptionalFromNull(Schema.String),
  fileMimeType: OptionalFromNull(Schema.String),
  fileName: OptionalFromNull(Schema.String),
  fileSize: OptionalFromNull(Schema.Int),
});
type FileColumnValues = typeof FileColumns.Type;

export const FILE_COLUMN_KEYS = {
  fileId: "file_id",
  fileKind: "file_kind",
  fileMimeType: "file_mime_type",
  fileName: "file_name",
  fileSize: "file_size",
} as const;

/** The file the columns describe; none unless its id and a known kind are set. */
const fileOf = (columns: FileColumnValues): GroupMemoryFile | undefined =>
  columns.fileId === undefined ||
  columns.fileKind === undefined ||
  !isGroupFileKind(columns.fileKind)
    ? undefined
    : {
        fileId: columns.fileId,
        fileSize: columns.fileSize,
        filename: columns.fileName ?? columns.fileId,
        kind: columns.fileKind,
        mimeType: columns.fileMimeType,
      };

/** A decoded row with its file columns folded into one optional `file`. */
export const withFile = <Row extends FileColumnValues>(
  row: Row
): Omit<Row, keyof FileColumnValues> & { readonly file?: GroupMemoryFile } => {
  const { fileId, fileKind, fileMimeType, fileName, fileSize, ...rest } = row;
  const file = fileOf({ fileId, fileKind, fileMimeType, fileName, fileSize });
  return file === undefined ? rest : { ...rest, file };
};

/** One file a sender sent shortly before addressing the bot. */
export type GroupMessageFile = GroupMemoryFile & { readonly messageId: number };

/**
 * Which earlier files an addressed group message may reach: the sender's own,
 * in the same chat and topic (none outside a forum topic), sent before it
 * (`messageId`), after the bot's last answer there (`botId` is the bot's
 * sender id) and no earlier than `since`. The newest `limit` of them.
 */
export const RecentFilesQuerySchema = Schema.Struct({
  botId: Schema.Int,
  chatId: Schema.Int,
  limit: Schema.Int,
  messageId: Schema.Int,
  senderId: Schema.Int,
  since: Millis,
  threadId: Schema.optional(Schema.Int),
});
export type GroupRecentFilesQuery = typeof RecentFilesQuerySchema.Type;

const RecentFileRecord = Schema.Struct({
  ...FileColumns.fields,
  messageId: Schema.Int,
}).pipe(Schema.encodeKeys({ ...FILE_COLUMN_KEYS, messageId: "message_id" }));

/** `GroupMemoryRepo.recentFiles` over the repo's SQL client. */
export const recentFilesWith = (sql: SqlClient.SqlClient) => {
  const selectRecentFiles = SqlSchema.findAll({
    Request: RecentFilesQuerySchema,
    Result: RecentFileRecord,
    execute: (query) => {
      const thread = query.threadId ?? null;
      return sql`SELECT * FROM (
          SELECT message_id, file_id, file_kind, file_name, file_mime_type, file_size
          FROM group_messages
          WHERE chat_id = ${query.chatId} AND sender_id = ${query.senderId}
            AND thread_id IS ${thread}
            AND file_id IS NOT NULL AND file_kind IS NOT NULL
            AND message_id < ${query.messageId}
            AND COALESCE(sent_at, created_at) >= ${query.since}
            AND message_id > COALESCE((
              SELECT max(message_id) FROM group_messages
              WHERE chat_id = ${query.chatId} AND sender_id = ${query.botId}
                AND thread_id IS ${thread} AND message_id < ${query.messageId}
            ), 0)
          ORDER BY message_id DESC LIMIT ${query.limit}
        ) ORDER BY message_id`;
    },
  });

  return Effect.fn("GroupMemoryRepo.recentFiles")(function* recentFiles(
    query: GroupRecentFilesQuery
  ) {
    const rows = yield* selectRecentFiles(query);
    return rows.flatMap((row): GroupMessageFile[] => {
      const file = fileOf(row);
      return file === undefined ? [] : [{ ...file, messageId: row.messageId }];
    });
  }, persistence("GroupMemoryRepo.recentFiles"));
};
