import { tmpdir } from "node:os";

import { Schema } from "effect";

import { readOnlyStatement } from "./chat-snapshot";

const WORKER = new URL("../chat-query-worker.ts", import.meta.url).pathname;

interface QueryLimits {
  readonly maxBytes: number;
  readonly maxMemoryMb: number;
  readonly maxCell: number;
  readonly maxRows: number;
  readonly timeoutMs: number;
}

export const QUERY_LIMITS: QueryLimits = {
  maxBytes: 48_000,
  maxCell: 2000,
  maxMemoryMb: 512,
  maxRows: 500,
  timeoutMs: 10_000,
};

const MS_PER_S = 1000;

const QueryAnswerSchema = Schema.Union([
  Schema.Struct({
    columns: Schema.Array(Schema.String),
    rows: Schema.Array(Schema.Array(Schema.Unknown)),
    truncated: Schema.Boolean,
  }),
  Schema.Struct({ error: Schema.String }),
]);

/** A query's answer as the run reads it. */
export type QueryAnswer = typeof QueryAnswerSchema.Type;

/** How far past `maxBytes` the worker's answer may run: JSON escapes. */
const OUTPUT_CAP = 4;

/** Read a stream, or undefined once it passes `maxBytes`. */
const readCapped = async (
  stream: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<string | undefined> => {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBytes) {
      break;
    }
    chunks.push(chunk);
  }
  return size > maxBytes ? undefined : Buffer.concat(chunks).toString("utf-8");
};

const KIB_PER_MB = 1024;

/**
 * The worker's argv. On Linux it starts under an address-space limit
 * (`ulimit -v`, RLIMIT_AS), so a query that allocates more fails inside
 * SQLite or kills the worker, never the bot. SQLite's own `hard_heap_limit`
 * does nothing in Bun's build, which keeps no memory statistics. Other
 * systems refuse or ignore the limit, so there the time limit stands alone.
 */
const workerCommand = (limits: QueryLimits, snapshotPath: string) => {
  const command = [
    process.execPath,
    WORKER,
    snapshotPath,
    String(limits.maxRows),
    String(limits.maxCell),
    String(limits.maxBytes),
  ];
  return process.platform === "linux"
    ? [
        "/bin/sh",
        "-c",
        'ulimit -v "$0" && exec "$@"',
        String(limits.maxMemoryMb * KIB_PER_MB),
        ...command,
      ]
    : command;
};

/**
 * Run one read-only query against a chat snapshot file in a child process of its
 * own, under a memory limit, killed when it outlives the time limit. bun:sqlite can
 * neither interrupt a statement nor restrict one with an authorizer, so the
 * child is the time limit, and the snapshot, which holds one chat and nothing
 * else, is the isolation.
 */
export const runChatQuery = async (input: {
  limits?: Partial<QueryLimits>;
  snapshotPath: string;
  sql: string;
}): Promise<QueryAnswer> => {
  const limits = { ...QUERY_LIMITS, ...input.limits };
  const statement = readOnlyStatement(input.sql);
  if (!statement.ok) {
    return { error: statement.reason };
  }
  const child = Bun.spawn(workerCommand(limits, input.snapshotPath), {
    cwd: tmpdir(),
    env: {},
    stderr: "ignore",
    stdin: "pipe",
    stdout: "pipe",
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, limits.timeoutMs);
  try {
    await child.stdin.write(statement.sql);
    await child.stdin.end();
    const output = await readCapped(child.stdout, OUTPUT_CAP * limits.maxBytes);
    if (output === undefined) {
      child.kill("SIGKILL");
    }
    const code = await child.exited;
    if (timedOut) {
      return {
        error: `The query ran longer than ${limits.timeoutMs / MS_PER_S} s and was stopped.`,
      };
    }
    if (code !== 0 || output === undefined || output.length === 0) {
      return { error: "The query failed or ran out of memory." };
    }
    return Schema.decodeUnknownSync(Schema.fromJsonString(QueryAnswerSchema))(
      output
    );
  } finally {
    clearTimeout(timer);
  }
};
