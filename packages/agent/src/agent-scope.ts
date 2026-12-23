import { createHash, randomUUID } from "node:crypto";
import { totalmem } from "node:os";

import { DATA_DIR } from "@workspace/env/paths";
import { spawn, which } from "bun";
import { Effect } from "effect";

import { logOutside } from "./log-sink";
import type { ProviderId } from "./types";

/**
 * One systemd scope per run outside the bwrap view (a view already ends with
 * all it holds). The CLI and everything it starts, detached or not, sit in
 * the scope, so stopping it ends what outlived the CLI. `systemd-run --scope`
 * execs the CLI in place: pid, stdio and signals stay the bot's own child's.
 * Without a systemd user manager runs start as plain children.
 */

/** Every clone's runs share this slice, so its memory limit covers them all. */
const SLICE = "app-telegramagents.slice";

const HASH_LENGTH = 12;

/** Names this clone's scopes: several bots may run under one account. */
const UNIT_PREFIX = `telegramagents-${createHash("sha256")
  .update(DATA_DIR)
  .digest("hex")
  .slice(0, HASH_LENGTH)}`;

/** What systemd shows instead of the command line, which names the prompt. */
const DESCRIPTION = "Telegram bot agent run";

const CALL_TIMEOUT_MS = 5000;
/** Above the scopes' own 10 s between SIGTERM and SIGKILL. */
const STOP_ALL_TIMEOUT_MS = 15_000;

const SCOPE_PROPERTIES = ["--property=TimeoutStopSec=10s"];
/** Scopes take it since systemd 253: a run that loses a process to the OOM killer ends whole. */
const OOM_PROPERTIES = ["--property=OOMPolicy=stop"];

const THROTTLE_HEADROOM_BYTES = 6_442_450_944;
const KILL_HEADROOM_BYTES = 4_294_967_296;
const MIN_THROTTLE_SHARE = 0.5;
const MIN_KILL_SHARE = 0.75;

/**
 * All runs together are throttled once about 6 GB are left to the machine and
 * killed at 4 GB; a small machine gives them half and three quarters.
 */
const memoryLimits = (total: number) => ({
  high: Math.max(
    total - THROTTLE_HEADROOM_BYTES,
    Math.floor(total * MIN_THROTTLE_SHARE)
  ),
  max: Math.max(
    total - KILL_HEADROOM_BYTES,
    Math.floor(total * MIN_KILL_SHARE)
  ),
});

interface ScopeHost {
  readonly env: string;
  readonly properties: readonly string[];
  readonly runtimeDir: string;
  readonly systemctl: string;
  readonly systemdRun: string;
}

let host: ScopeHost | undefined;

/** Run a command to its end: its exit code, null when it did not start or finish. */
const exitCodeOf = async (
  cmd: readonly string[],
  timeout = CALL_TIMEOUT_MS
) => {
  try {
    const proc = spawn({
      cmd: [...cmd],
      stderr: "ignore",
      stdin: "ignore",
      stdout: "ignore",
      timeout,
    });
    await proc.exited;
    return proc.exitCode;
  } catch {
    return null;
  }
};

const scopeArgv = (
  { systemdRun }: Pick<ScopeHost, "systemdRun">,
  properties: readonly string[],
  unit: string
) => [
  systemdRun,
  "--user",
  "--scope",
  "--quiet",
  "--collect",
  `--slice=${SLICE}`,
  `--unit=${unit}`,
  `--description=${DESCRIPTION}`,
  ...properties,
  "--",
];

const newUnit = (name: string) =>
  `${UNIT_PREFIX}-${name}-${randomUUID()}.scope`;

/**
 * Stop every scope of this clone: at boot the ones a crashed bot left, at
 * shutdown whatever is still stopping. False when systemd did not finish.
 */
export const stopAgentScopes = async () =>
  host === undefined ||
  (await exitCodeOf(
    [host.systemctl, "--user", "stop", `${UNIT_PREFIX}-*.scope`],
    STOP_ALL_TIMEOUT_MS
  )) === 0;

const findHost = async (): Promise<ScopeHost | undefined> => {
  const runtimeDir = process.env.XDG_RUNTIME_DIR ?? "";
  const systemdRun = which("systemd-run");
  const systemctl = which("systemctl");
  const env = which("env");
  if (
    runtimeDir === "" ||
    systemdRun === null ||
    systemctl === null ||
    env === null
  ) {
    return undefined;
  }
  for (const properties of [
    [...SCOPE_PROPERTIES, ...OOM_PROPERTIES],
    SCOPE_PROPERTIES,
  ]) {
    const probe = [
      ...scopeArgv({ systemdRun }, properties, newUnit("probe")),
      env,
    ];
    // oxlint-disable-next-line no-await-in-loop -- the second is tried only when the first fails
    if ((await exitCodeOf(probe)) === 0) {
      return { env, properties, runtimeDir, systemctl, systemdRun };
    }
  }
  return undefined;
};

const limitMemory = async (systemctl: string) => {
  const { high, max } = memoryLimits(totalmem());
  const code = await exitCodeOf([
    systemctl,
    "--user",
    "set-property",
    "--runtime",
    SLICE,
    `MemoryHigh=${high}`,
    `MemoryMax=${max}`,
  ]);
  return code === 0;
};

/**
 * Check once at boot whether this host can hold runs in scopes, limit their
 * memory and stop what an earlier bot of this clone left. Undefined when
 * runs start as plain children.
 */
export const pinAgentScopes = async () => {
  host = await findHost();
  return host === undefined
    ? undefined
    : {
        cleared: await stopAgentScopes(),
        limited: await limitMemory(host.systemctl),
      };
};

const NOT_LOADED = 5;

const stopScope = async (systemctl: string, unit: string) => {
  const code = await exitCodeOf([
    systemctl,
    "--user",
    "stop",
    "--no-block",
    unit,
  ]);
  // Not loaded: nothing outlived the CLI, so systemd dropped the scope.
  if (code !== 0 && code !== NOT_LOADED) {
    logOutside(Effect.logWarning("agent scope did not stop", { code, unit }));
  }
};

/** What `systemd-run` needs or sets that the CLI must see as the run gave it. */
const SYSTEMD_NAMES = ["INVOCATION_ID", "XDG_RUNTIME_DIR"];

type Env = Readonly<Record<string, string | undefined>>;

/** How to start one run's CLI, and how to end what it leaves. */
export interface AgentScope {
  /** Goes before the CLI and its arguments; empty without systemd. */
  readonly argv: readonly string[];
  readonly env: Env;
  /** Call once the CLI is gone. */
  readonly stop: () => void;
}

/** A scope for one CLI that is to see exactly `env`. */
export const openAgentScope = (provider: ProviderId, env: Env): AgentScope => {
  if (host === undefined) {
    return {
      argv: [],
      env,
      stop: () => {
        // A plain child: nothing holds what it started.
      },
    };
  }
  const { properties, runtimeDir, systemctl } = host;
  const unit = newUnit(provider);
  return {
    argv: [
      ...scopeArgv(host, properties, unit),
      host.env,
      ...SYSTEMD_NAMES.map((name) => `--unset=${name}`),
      ...SYSTEMD_NAMES.flatMap((name) =>
        env[name] === undefined ? [] : [`${name}=${env[name]}`]
      ),
    ],
    env: { ...env, XDG_RUNTIME_DIR: runtimeDir },
    stop: () => {
      void stopScope(systemctl, unit);
    },
  };
};
