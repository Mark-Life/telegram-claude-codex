#!/usr/bin/env bun

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { GroupMemoryRepo, isValidTimeZone, SettingsRepo } from "@workspace/db";
import type { GroupFact, PersistenceError } from "@workspace/db";
import { parseDefaultTz } from "@workspace/env/bot";
import {
  Cause,
  Effect,
  Layer,
  ManagedRuntime,
  Option,
  Result,
  Schema,
} from "effect";

import { QUERY_LIMITS, runChatQuery } from "./lib/chat-query";
import { buildSnapshot, CHAT_SCHEMA } from "./lib/chat-snapshot";
import { DbCliLive, quietLogger } from "./lib/db-cli";
import { ownerZoneText } from "./lib/owner-zone";

const option = (name: string): string | undefined => {
  const index = process.argv.indexOf(name);
  let value: string | undefined;
  if (index !== -1) {
    value = process.argv.at(index + 1);
  }
  return value;
};

const chatArg = option("--chat");
const actorArg = option("--actor");
const currentChatId = Schema.decodeUnknownSync(Schema.NumberFromString)(
  chatArg
);
const actorId =
  actorArg === undefined
    ? undefined
    : Schema.decodeUnknownSync(Schema.NumberFromString)(actorArg);

if (!Number.isSafeInteger(currentChatId)) {
  throw new TypeError("Expected --chat <id>");
}
const chatId = currentChatId;

/**
 * The repositories over the bot database. This process speaks JSON-RPC on
 * stdout, so the logger is provided *to* the layer: the Database layer's own
 * log lines, like every later one, go to stderr or nowhere.
 */
const runtime = ManagedRuntime.make(
  DbCliLive.pipe(Layer.provideMerge(quietLogger))
);

/**
 * Run one repository call. A storage failure is logged once here and then
 * rejects with the `PersistenceError` itself, which the tool handler turns
 * into the agent-facing error result.
 */
const memory = async <A>(
  use: (repo: GroupMemoryRepo["Service"]) => Effect.Effect<A, PersistenceError>
) =>
  await runtime.runPromise(
    GroupMemoryRepo.use(use).pipe(
      Effect.tapError((error) =>
        Effect.logError("group memory call failed", Cause.fail(error))
      )
    )
  );

type ToolResultValue =
  | GroupFact
  | readonly GroupFact[]
  | undefined
  | { deleted: boolean };
const JSON_INDENT = 2;

const jsonResult = (value: ToolResultValue) => ({
  content: [
    { text: JSON.stringify(value, null, JSON_INDENT), type: "text" as const },
  ],
});

/**
 * This chat's messages as a database file of their own, in a private
 * directory removed when this process ends. Made at the first query and kept
 * for this process, which lives as long as one run.
 */
let snapshot: Promise<string> | undefined;
const chatSnapshot = async () => {
  snapshot ??= (async () => {
    const messages = await memory((repo) => repo.chatMessages(chatId));
    const dir = mkdtempSync(path.join(tmpdir(), "chat-query-"));
    process.once("exit", () => {
      rmSync(dir, { force: true, recursive: true });
    });
    const file = path.join(dir, "chat.db");
    buildSnapshot({ messages, path: file });
    return file;
  })();
  try {
    return await snapshot;
  } catch (error) {
    snapshot = undefined;
    throw error;
  }
};

/**
 * The owner's zone: `/settings` first, else the bot's `DEFAULT_TZ` (passed as
 * `--default-tz`, since an agent CLI starts this server with its own env).
 */
const ownerZone = async () => {
  const stored = await runtime.runPromise(
    SettingsRepo.use((settings) => settings.get("default_tz"))
  );
  const fallback = parseDefaultTz(option("--default-tz"));
  return Option.getOrElse(Option.filter(stored, isValidTimeZone), () =>
    Result.isSuccess(fallback) ? fallback.success : "UTC"
  );
};

const errorResult = (error: Error) => ({
  content: [
    {
      text: error.message,
      type: "text" as const,
    },
  ],
  isError: true,
});

const QueryArgs = Schema.Struct({ sql: Schema.String });
const AddFactArgs = Schema.Struct({
  content: Schema.String,
  kind: Schema.String,
});
const UpdateFactArgs = Schema.Struct({
  content: Schema.optional(Schema.String),
  fact_id: Schema.Number,
  kind: Schema.optional(Schema.String),
});
const DeleteFactArgs = Schema.Struct({ fact_id: Schema.Number });

const canTouchFact = async (factId: number) => {
  const fact = await memory((repo) => repo.getFact(factId));
  if (Option.isNone(fact)) {
    throw new Error(`Fact ${factId} does not exist`);
  }
  if (fact.value.chatId !== chatId) {
    throw new Error(`Fact ${factId} does not belong to this chat`);
  }
  return fact.value;
};

const queryTool = (zoneText: string) => ({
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

const factTools = [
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

// oxlint-disable-next-line typescript/no-deprecated -- Low-level schemas keep chat_id absent from the model-controlled contract
const server = new Server(
  { name: "telegram-group-memory", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    queryTool(ownerZoneText(await ownerZone(), new Date())),
    ...factTools,
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    const args = request.params.arguments ?? {};
    switch (request.params.name) {
      case "query": {
        const input = Schema.decodeUnknownSync(QueryArgs)(args);
        const answer = await runChatQuery({
          snapshotPath: await chatSnapshot(),
          sql: input.sql,
        });
        if ("error" in answer) {
          throw new Error(answer.error);
        }
        return {
          content: [{ text: JSON.stringify(answer), type: "text" as const }],
        };
      }
      case "list_facts": {
        return jsonResult(await memory((repo) => repo.listFacts(chatId)));
      }
      case "add_fact": {
        const input = Schema.decodeUnknownSync(AddFactArgs)(args);
        const content = input.content.trim();
        const kind = input.kind.trim();
        if (content.length === 0 || kind.length === 0) {
          throw new Error("kind and content must not be blank");
        }
        const fact = {
          chatId,
          content,
          createdByUserId:
            actorId !== undefined && Number.isSafeInteger(actorId)
              ? actorId
              : undefined,
          kind,
        };
        return jsonResult(await memory((repo) => repo.addFact(fact)));
      }
      case "update_fact": {
        const input = Schema.decodeUnknownSync(UpdateFactArgs)(args);
        await canTouchFact(input.fact_id);
        const patch = {
          content: input.content?.trim(),
          id: input.fact_id,
          kind: input.kind?.trim(),
        };
        const updated = await memory((repo) => repo.updateFact(patch));
        return jsonResult(Option.getOrUndefined(updated));
      }
      case "delete_fact": {
        const input = Schema.decodeUnknownSync(DeleteFactArgs)(args);
        await canTouchFact(input.fact_id);
        const deleted = await memory((repo) => repo.deleteFact(input.fact_id));
        return jsonResult({ deleted });
      }
      default: {
        throw new Error(`Unknown tool: ${request.params.name}`);
      }
    }
  } catch (error) {
    return errorResult(
      error instanceof Error ? error : new Error(String(error))
    );
  }
});

/**
 * Close the database (checkpointing the WAL) once the transport is gone.
 * Forked, not awaited: the hook is a sync callback, and `disposeEffect`
 * cannot fail. With stdin closed and the db released nothing keeps the
 * process alive, so it ends on its own.
 */
// oxlint-disable-next-line unicorn/prefer-add-event-listener -- Protocol exposes `onclose` only
server.onclose = () => {
  Effect.runFork(runtime.disposeEffect);
};
// A listener replaces the default termination, so the process must end
// itself once the connection is closed.
process.once("SIGTERM", () => {
  Effect.runFork(
    runtime.disposeEffect.pipe(
      Effect.ensuring(
        Effect.sync(() => {
          process.exit(0);
        })
      )
    )
  );
});

await server.connect(new StdioServerTransport());
