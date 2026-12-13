import { QUERY_LIMITS } from "./chat-query";
import { CHAT_SCHEMA } from "./chat-snapshot";

/** The `group_memory` tool contract, as the model reads it. */
export const queryTool = (zoneText: string) => ({
  annotations: { openWorldHint: false, readOnlyHint: true },
  description: `${CHAT_SCHEMA}
One read-only SQLite query over this chat's stored messages, max ${QUERY_LIMITS.maxRows} rows. Times are UTC; ${zoneText}. Words: JOIN messages_fts ON messages_fts.rowid = messages.id WHERE messages_fts MATCH 'word*'.`,
  inputSchema: {
    additionalProperties: false,
    properties: { sql: { type: "string" } },
    required: ["sql"],
    type: "object",
  },
  name: "query",
});

export const factTools = [
  {
    annotations: { openWorldHint: false, readOnlyHint: true },
    description: "List this chat's saved facts.",
    inputSchema: {
      additionalProperties: false,
      properties: {},
      type: "object",
    },
    name: "list_facts",
  },
  {
    annotations: { destructiveHint: false, openWorldHint: false },
    description: "Save one durable fact from this chat.",
    inputSchema: {
      additionalProperties: false,
      properties: {
        content: { description: "The fact.", type: "string" },
        kind: { description: "Short category.", type: "string" },
      },
      required: ["kind", "content"],
      type: "object",
    },
    name: "add_fact",
  },
  {
    annotations: { destructiveHint: false, openWorldHint: false },
    description: "Correct a fact.",
    inputSchema: {
      additionalProperties: false,
      properties: {
        content: { type: "string" },
        fact_id: { type: "number" },
        kind: { type: "string" },
      },
      required: ["fact_id"],
      type: "object",
    },
    name: "update_fact",
  },
  {
    annotations: { destructiveHint: true, openWorldHint: false },
    description: "Delete a fact.",
    inputSchema: {
      additionalProperties: false,
      properties: { fact_id: { type: "number" } },
      required: ["fact_id"],
      type: "object",
    },
    name: "delete_fact",
  },
] as const;

export { ownerZoneText } from "./owner-zone";
