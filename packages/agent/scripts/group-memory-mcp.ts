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
import { GroupMemoryRepo, SettingsRepo } from "@workspace/db";
import type { GroupFact, PersistenceError } from "@workspace/db";
import { Cause, Effect, Layer, ManagedRuntime, Option, Schema } from "effect";

import { runChatQuery } from "./lib/chat-query";
import { buildSnapshot } from "./lib/chat-snapshot";
import { DbCliLive, quietLogger } from "./lib/db-cli";
import { factTools, queryTool } from "./lib/group-memory-tools";
import { ownerZone, ownerZoneText } from "./lib/owner-zone";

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

// oxlint-disable-next-line typescript/no-deprecated -- Low-level schemas keep chat_id absent from the model-controlled contract
const server = new Server(
  { name: "telegram-group-memory", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    queryTool(
      ownerZoneText(
        await runtime.runPromise(
          ownerZone({
            defaultTz: option("--default-tz"),
            stored: SettingsRepo.use((settings) => settings.get("default_tz")),
          })
        ),
        new Date()
      )
    ),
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
