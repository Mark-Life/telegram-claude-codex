/**
 * The db's types and pure helpers, for any handler that reads a row or builds
 * a key. Nothing here touches the database: the ops live in `./bridge`, whose
 * import path marks every crossing into the runtime, and the repositories
 * themselves are wired once in `./layer`.
 */
export type {
  ComposeMessage,
  GroupAccess,
  GroupChat,
  GroupEntry,
  GroupFileKind,
  GroupMemoryMessage,
  GroupMessageFile,
  QuotaRequest,
  QuotaVerdict,
  ReminderEntry,
  SettingChange,
  SettingKey,
  StoredTier,
  TaskEntry,
  UserEntry,
} from "@workspace/db";
export {
  ALBUM_ITEM_KIND,
  dayKey,
  isStale,
  isStoredTier,
  PRESENCE_TTL_MS,
} from "@workspace/db";
export type {
  ThreadEntry,
  ThreadKey,
  ThreadPick,
  ThreadRecord,
} from "./threads";
