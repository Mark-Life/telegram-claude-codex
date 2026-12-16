/**
 * Values a prompt interpolates. A builder is fed `token(key)` (or a sample
 * number) instead of a real value, so the page can find every place the
 * value lands, highlight it and let the reader type another one.
 */
export interface DocVar {
  readonly group: "persona" | "run" | "task" | "chat" | "paths" | "files";
  readonly key: string;
  readonly label: string;
  readonly sample: string;
}

const OPEN = "⟦";
const CLOSE = "⟧";

export const token = (key: string) => `${OPEN}${key}${CLOSE}`;

export const TOKEN_RE = /⟦(?<key>[A-Za-z]\w*)⟧/gu;

/** Numbers no real id has, so a literal replace finds only the variable. */
export const NUMBER_SAMPLES = {
  chatId: 7_000_000_001,
  ownerId: 7_000_000_005,
  peerUserId: 7_000_000_004,
  threadId: 7_000_000_002,
  userId: 7_000_000_003,
} as const;

/** The moment fixture messages and reminders are dated, shown as `dateTime`. */
export const FIXTURE_TIME = Date.parse("2026-12-13T06:00:00.000Z");

export const DOC_VARS: readonly DocVar[] = [
  { group: "persona", key: "callName", label: "Bot name", sample: "Assistant" },
  { group: "persona", key: "ownerName", label: "Owner name", sample: "Alex" },
  {
    group: "persona",
    key: "ownerUsername",
    label: "Owner username",
    sample: "owner_example",
  },
  { group: "persona", key: "ownerId", label: "Owner id", sample: "111111111" },
  { group: "run", key: "userName", label: "User name", sample: "Sam" },
  {
    group: "run",
    key: "userUsername",
    label: "User username",
    sample: "user_example",
  },
  {
    group: "run",
    key: "userMessage",
    label: "User message",
    sample: "Find me a good restaurant for tonight",
  },
  { group: "run", key: "chatId", label: "Chat id", sample: "123456789" },
  { group: "run", key: "threadId", label: "Topic id", sample: "42" },
  {
    group: "run",
    key: "userId",
    label: "Requester user id",
    sample: "123456789",
  },
  { group: "run", key: "apiKeyName", label: "API key name", sample: "chatgpt" },
  {
    group: "run",
    key: "apiInput",
    label: "API input",
    sample: '{"order": 1042}',
  },
  {
    group: "task",
    key: "taskTitle",
    label: "Task title",
    sample: "Morning digest",
  },
  {
    group: "task",
    key: "taskPrompt",
    label: "Task instruction",
    sample: "Collect the overnight news",
  },
  {
    group: "task",
    key: "scriptOutput",
    label: "Script output",
    sample: "3 new orders",
  },
  { group: "chat", key: "chatTitle", label: "Group title", sample: "Family" },
  { group: "chat", key: "senderName", label: "Sender name", sample: "Maria" },
  { group: "chat", key: "peerName", label: "Business peer", sample: "Ivan" },
  {
    group: "chat",
    key: "messageText",
    label: "Earlier message",
    sample: "Who picks up the kids today?",
  },
  {
    group: "chat",
    key: "dateTime",
    label: "Date and time",
    sample: "2026-12-13T06:00:00.000Z",
  },
  {
    group: "chat",
    key: "timeZone",
    label: "Time zone",
    sample: "Europe/Moscow",
  },
  {
    group: "chat",
    key: "taskResult",
    label: "Task result",
    sample: "Done: 3 new orders",
  },
  {
    group: "paths",
    key: "workDir",
    label: "Work dir",
    sample: "/home/bot/projects",
  },
  {
    group: "paths",
    key: "repoRoot",
    label: "Bot repo",
    sample: "/home/bot/owner-telegram-bot/",
  },
  {
    group: "paths",
    key: "claudeDir",
    label: "Claude config dir",
    sample: "/home/bot/.claude",
  },
  {
    group: "paths",
    key: "codexHome",
    label: "Codex home",
    sample: "/home/bot/.codex",
  },
  {
    group: "paths",
    key: "piDir",
    label: "pi agent dir",
    sample: "/home/bot/.pi/agent",
  },
  {
    group: "files",
    key: "workspaceRules",
    label: "Workspace AGENTS.md",
    sample: "(text of the workspace AGENTS.md)",
  },
  {
    group: "files",
    key: "importedRules",
    label: "File an @-line imports",
    sample: "(text of a file an @<path> line names)",
  },
  {
    group: "files",
    key: "userRules",
    label: "CLI user-level rules",
    sample: "(text of the CLI's own user-level rules file)",
  },
];

const samples = new Map(DOC_VARS.map((v) => [v.key, v.sample]));

export const sampleOf = (key: string) => samples.get(key) ?? key;

/** Swap each literal (a fixture path, a sample number) for its token, in order. */
export const tokenize = (
  text: string,
  literals: readonly (readonly [literal: string, key: string])[]
) => {
  let out = text;
  for (const [literal, key] of literals) {
    out = out.replaceAll(literal, token(key));
  }
  return out;
};

/** The text a model receives with the sample values in place. */
export const withSamples = (text: string) =>
  text.replaceAll(TOKEN_RE, (_, key: string) => sampleOf(key));

/** Which variables a text holds, in order of first use. */
export const varsIn = (text: string) => [
  ...new Set([...text.matchAll(TOKEN_RE)].map((m) => m.groups?.key ?? "")),
];
