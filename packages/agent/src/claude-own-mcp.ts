import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

import type { McpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import { Option, Predicate, Schema } from "effect";

import { settingsText } from "./claude-denies";
import { claudeStateFile } from "./state-roots";

type OwnMcpServers = Record<string, McpServerConfig>;

const McpServers = Schema.optional(
  Schema.Record(Schema.String, Schema.Unknown)
);

const decodeStateFile = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      mcpServers: McpServers,
      projects: Schema.optional(
        Schema.Record(Schema.String, Schema.Struct({ mcpServers: McpServers }))
      ),
    })
  )
);

/** Enough to tell a server from junk: the CLI checks the rest and drops a bad one. */
const isServer = (value: unknown): value is McpServerConfig =>
  Predicate.hasProperty(value, "command") ||
  Predicate.hasProperty(value, "url");

const serversIn = (entries: typeof McpServers.Type): OwnMcpServers =>
  Object.fromEntries(
    Object.entries(entries ?? {}).flatMap(([name, value]) =>
      isServer(value) ? [[name, value]] : []
    )
  );

/** The nearest directory from `dir` up that holds a `.git`, if any. */
const gitRoot = (dir: string): string | undefined => {
  if (existsSync(path.join(dir, ".git"))) {
    return dir;
  }
  const parent = path.dirname(dir);
  return parent === dir ? undefined : gitRoot(parent);
};

/** The key Claude files a project under: its git root, else the directory. */
const projectKey = (projectDir: string) => {
  const dir = existsSync(projectDir)
    ? realpathSync(projectDir)
    : path.resolve(projectDir);
  return gitRoot(dir) ?? dir;
};

/**
 * The MCP servers the account added with `claude mcp add`, for every project
 * (`--scope user`) and for this one (`--scope local`, which wins), as a
 * terminal in `projectDir` loads them. A repo's `.mcp.json` is left out: a
 * terminal asks before it starts those, and a run has nobody to ask.
 */
export const claudeOwnMcpServers = (projectDir: string): OwnMcpServers =>
  Option.match(decodeStateFile(settingsText(claudeStateFile())), {
    onNone: () => ({}),
    onSome: ({ mcpServers, projects }) => ({
      ...serversIn(mcpServers),
      ...serversIn(projects?.[projectKey(projectDir)]?.mcpServers),
    }),
  });
