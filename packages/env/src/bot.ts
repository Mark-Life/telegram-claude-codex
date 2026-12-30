import path from "node:path";

import {
  Config,
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
} from "effect";

import { DATA_DIR } from "./paths";
import { isHttpUrl, loadTranscribe } from "./transcribe";
import "./load-root-env";

const MAX_CONCURRENT_RUNS_DEFAULT = 4;
/**
 * Runs parked on background work at once, apart from the working limit: a
 * parked Claude CLI keeps about 110 MB, or 325 MB with the account's MCP
 * servers, and the turns its work starts later run on this permit too.
 */
const MAX_BACKGROUND_RUNS_DEFAULT = 3;

/**
 * The model tiers the router picks between, weakest first. The order is what
 * "one tier up" and "the nearest available tier" mean, so it ranks capability,
 * not price. Lives here so `CODEX_TIER_MODELS` is validated at boot.
 */
export const MODEL_TIERS = ["luna", "terra", "sol", "astra"] as const;

export type ModelTier = (typeof MODEL_TIERS)[number];

export type TierModels = Partial<Record<ModelTier, string>>;

export const isModelTier = (name: string | undefined): name is ModelTier =>
  MODEL_TIERS.some((tier) => tier === name);

/**
 * Parses a provider's tier map (`luna=gpt-6-luna,terra=gpt-5.6-terra`) into a
 * tier-to-slug map; `envName` is the variable it came from, named in every
 * failure. Fails on an unknown or repeated tier, a pair without `=` or an
 * empty side. A tier left out is simply absent. Blank input => none.
 */
export const parseTierModels = (
  raw: string | undefined,
  envName = "CODEX_TIER_MODELS"
) => {
  if (raw === undefined || raw.trim().length === 0) {
    return Result.succeed(Option.none<TierModels>());
  }
  const models: TierModels = {};
  for (const pair of raw.split(",")) {
    const [name = "", slug = "", ...rest] = pair
      .split("=")
      .map((part) => part.trim());
    if (rest.length > 0 || name.length === 0 || slug.length === 0) {
      return Result.fail(`${envName}: malformed pair "${pair.trim()}"`);
    }
    if (!isModelTier(name)) {
      return Result.fail(
        `${envName}: unknown tier "${name}", expected one of ${MODEL_TIERS.join(", ")}`
      );
    }
    if (models[name] !== undefined) {
      return Result.fail(`${envName}: tier "${name}" given twice`);
    }
    models[name] = slug;
  }
  return Result.succeed(Option.some(models));
};

/** The zone reminders are read in when `DEFAULT_TZ` is unset. */
export const DEFAULT_TZ_FALLBACK = "Europe/Sofia";

/**
 * Parses `DEFAULT_TZ`: an IANA zone this runtime knows. Blank => the fallback.
 * `Intl.DateTimeFormat` throws on a zone it does not know.
 */
export const parseDefaultTz = (raw: string | undefined) => {
  const tz = raw?.trim() ?? "";
  if (tz.length === 0) {
    return Result.succeed(DEFAULT_TZ_FALLBACK);
  }
  try {
    Intl.DateTimeFormat("en-US", { timeZone: tz });
    return Result.succeed(tz);
  } catch {
    return Result.fail(`DEFAULT_TZ: unknown IANA timezone "${tz}"`);
  }
};

/** How account writes from a run reach Telegram: after a button, or at once. */
export const ACCOUNT_WRITE_MODES = ["confirm", "direct"] as const;

export type AccountWriteMode = (typeof ACCOUNT_WRITE_MODES)[number];

/**
 * Parses `TELEGRAM_ACCOUNT_WRITES`. Blank => `confirm`, the safe side: every
 * send, forward, edit and delete waits for the owner's button.
 */
export const parseAccountWrites = (raw: string | undefined) => {
  const mode = raw?.trim() ?? "";
  if (mode.length === 0) {
    return Result.succeed<AccountWriteMode>("confirm");
  }
  const known = ACCOUNT_WRITE_MODES.find((candidate) => candidate === mode);
  return known === undefined
    ? Result.fail(
        `TELEGRAM_ACCOUNT_WRITES: expected confirm or direct, got "${mode}"`
      )
    : Result.succeed(known);
};

/** Blank counts as absent; the value is kept as written. */
const present = (name: string) =>
  Config.option(Config.String(name)).pipe(
    Config.map(Option.filter((value) => value.trim().length > 0))
  );

const presentSecret = (name: string) =>
  Config.option(Config.Redacted(name)).pipe(
    Config.map(
      Option.filter((value) => Redacted.value(value).trim().length > 0)
    )
  );

/**
 * The owner's own Telegram account (MTProto), from `TELEGRAM_API_ID` and
 * `TELEGRAM_API_HASH` (my.telegram.org). Both absent => the feature is off and
 * nothing about the bot changes; only one of them is a typo and stops the boot.
 */
const loadTelegramAccount = Effect.gen(function* loadTelegramAccount() {
  const apiId = yield* present("TELEGRAM_API_ID");
  const apiHash = yield* presentSecret("TELEGRAM_API_HASH");
  if (Option.isNone(apiId) && Option.isNone(apiHash)) {
    return Option.none();
  }
  if (Option.isNone(apiId) || Option.isNone(apiHash)) {
    return yield* Effect.die(
      "TELEGRAM_API_ID and TELEGRAM_API_HASH must be set together"
    );
  }
  const id = Number(apiId.value.trim());
  if (!Number.isSafeInteger(id) || id <= 0) {
    return yield* Effect.die("TELEGRAM_API_ID must be a positive integer");
  }
  const writes = parseAccountWrites(
    Option.getOrUndefined(
      yield* Config.option(Config.String("TELEGRAM_ACCOUNT_WRITES"))
    )
  );
  if (Result.isFailure(writes)) {
    return yield* Effect.die(writes.failure);
  }
  // Port of the loopback MCP server runs reach the account through; 0 lets
  // the OS pick a free one at boot, which is all a run ever needs.
  const mcpPort = yield* Config.Int("TELEGRAM_ACCOUNT_MCP_PORT").pipe(
    Config.withDefault(0)
  );
  return Option.some({
    apiHash: apiHash.value,
    apiId: id,
    mcpPort,
    writes: writes.success,
  });
});

/** The loopback port the HTTP API listens on when `API_PORT` is unset. */
const API_PORT_DEFAULT = 8787;
const PORT_MAX = 65_535;

/**
 * Parses `API_PUBLIC_URL`: the absolute http(s) URL clients reach the API at,
 * without a trailing slash. Blank => none, and the OpenAPI document names the
 * loopback address instead.
 */
export const parseApiPublicUrl = (raw: string | undefined) => {
  const url = raw?.trim().replace(/\/+$/u, "") ?? "";
  if (url.length === 0) {
    return Result.succeed(Option.none<string>());
  }
  return isHttpUrl(url)
    ? Result.succeed(Option.some(url))
    : Result.fail(`API_PUBLIC_URL: expected an http(s) URL, got "${url}"`);
};

/**
 * The HTTP API, from `API_ENABLED` (on with true/yes/on/1/y, off with
 * false/no/off/0/n or unset, any other value fails the boot), `API_PORT` and
 * `API_PUBLIC_URL`. Off => none and nothing listens. It always binds
 * 127.0.0.1: the public side is a reverse proxy's job.
 */
const loadApi = Effect.gen(function* loadApi() {
  const enabled = yield* Config.Boolean("API_ENABLED").pipe(
    Config.withDefault(false)
  );
  if (!enabled) {
    return Option.none();
  }
  const port = yield* Config.Int("API_PORT").pipe(
    Config.withDefault(API_PORT_DEFAULT)
  );
  if (port <= 0 || port > PORT_MAX) {
    return yield* Effect.die(`API_PORT must be 1-${PORT_MAX}, got ${port}`);
  }
  const publicUrl = parseApiPublicUrl(
    Option.getOrUndefined(yield* Config.option(Config.String("API_PUBLIC_URL")))
  );
  if (Result.isFailure(publicUrl)) {
    return yield* Effect.die(publicUrl.failure);
  }
  return Option.some({ port, publicUrl: publicUrl.success });
});

/**
 * Reads and validates all bot configuration from the environment.
 *
 * The required secret (BOT_TOKEN) and ALLOWED_USER_ID fail the layer build
 * when missing or malformed, so misconfiguration surfaces at boot rather than
 * at first use.
 */
const load = Effect.gen(function* load() {
  const botToken = yield* Config.Redacted("BOT_TOKEN");
  const allowedUserId = yield* Config.Int("ALLOWED_USER_ID");

  // Groq Whisper for voice notes. Absent or blank => voice is not
  // transcribed: a voice note gets a notice instead, and the bot works on.
  const groqApiKey = yield* presentSecret("GROQ_API_KEY");

  // Where the codex CLI is, when it is not on the service's PATH. Blank => the
  // bot resolves it at boot: PATH first, then the usual user-install
  // directories. See apps/telegram/src/provider-bin.ts for why PATH is not enough.
  const codexBin = yield* present("CODEX_BIN");

  // Which Claude Code binary runs, instead of the one the agent SDK ships
  // pinned with it. Blank => the bundled binary; a PATH `claude` only tells
  // the bot Claude is installed and logged in. An override moves with that
  // install's own updates.
  const claudeBin = yield* present("CLAUDE_BIN");

  // Which pi runs. Blank => PATH, then the managed installer's
  // ~/.pi/agent/bin/pi and the usual user bin dirs.
  const piBin = yield* present("PI_BIN");

  // Where bubblewrap is, when it is not on the service's PATH. Blank => PATH.
  // Found and working, it is the view every run but full access runs in.
  const bwrapBin = yield* present("BWRAP_BIN");

  // Where socat is, when it is not on the service's PATH. Blank => PATH.
  // Found, every view gets its own network and reaches out through a proxy.
  const socatBin = yield* present("SOCAT_BIN");

  const projectsDir = yield* Config.String("PROJECTS_DIR").pipe(
    Config.withDefault("/home/agent/projects")
  );

  // The one directory the assistant works in. When set, it replaces the
  // project picker entirely: every run happens here, user files live at the
  // root and the bot's own repo sits in `owner-telegram-bot/`. Absent => the
  // multi-project layout under PROJECTS_DIR.
  const workDir = yield* present("WORK_DIR");

  // Executor: the org-scoped MCP endpoint plus its key (a personal access
  // token) minted in its dashboard. Both optional — when either is absent,
  // agent runs get no Executor MCP server wired. The key is a secret =>
  // redacted. Blank strings are treated as absent.
  const executorMcpUrl = yield* present("EXECUTOR_MCP_URL");
  const executorApiKey = yield* presentSecret("EXECUTOR_API_KEY");
  // TypeSafe (typesafe.ai): the four Jev judgments run when a key is present.
  // Set per machine; absent => the model router answers Terra at medium
  // effort, the address judge falls back to the helper provider's cheap
  // one-turn pass (Codex, Claude or pi, or the owner's pick), and the task
  // and reminder judgments are skipped. Blanks are treated as absent.
  const typesafeApiKey = yield* presentSecret("TYPESAFE_API_KEY");

  // ElevenLabs: text to speech for voice replies (`send-voice-to-user.ts`).
  // Absent => a run that is asked for a voice reply is told voice is not set
  // up, and `/settings` → Голосовые ответы says a key is needed. Blanks are
  // treated as absent.
  const elevenLabsApiKey = yield* presentSecret("ELEVENLABS_API_KEY");

  // Codex and Claude slug per routed tier. Absent => the defaults in the agent
  // package, and for Claude the family map from its live model list. Parsed
  // again at import by `@workspace/agent`, which also drops a Claude slug the
  // account does not offer; failing here stops a typo at boot with a clear
  // message.
  for (const name of ["CODEX_TIER_MODELS", "CLAUDE_TIER_MODELS"]) {
    const tierModels = parseTierModels(
      Option.getOrUndefined(yield* Config.option(Config.String(name))),
      name
    );
    if (Result.isFailure(tierModels)) {
      yield* Effect.die(tierModels.failure);
    }
  }

  // Home zone for reminders. The reminders CLI gives new reminders this zone
  // (it reads the same variable); the formatter leaves it unlabelled.
  const parsedTz = parseDefaultTz(
    Option.getOrUndefined(yield* Config.option(Config.String("DEFAULT_TZ")))
  );
  const defaultTz = Result.isFailure(parsedTz)
    ? yield* Effect.die(parsedTz.failure)
    : parsedTz.success;

  const maxConcurrentRuns = yield* Config.Int("MAX_CONCURRENT_RUNS").pipe(
    Config.withDefault(MAX_CONCURRENT_RUNS_DEFAULT)
  );
  if (maxConcurrentRuns < 1) {
    return yield* Effect.die(
      `MAX_CONCURRENT_RUNS must be at least 1, got ${maxConcurrentRuns}`
    );
  }
  const maxBackgroundRuns = yield* Config.Int("MAX_BACKGROUND_RUNS").pipe(
    Config.withDefault(MAX_BACKGROUND_RUNS_DEFAULT)
  );

  // Wide-event ledger path (one JSON line per run); overridable via TG_LOG_FILE.
  // Resolved against the shared repo-root `.data`, never cwd, so the ledger sits
  // beside state.json whether the bot is started by turbo or directly with bun.
  const eventLogPath = yield* Config.String("TG_LOG_FILE").pipe(
    Config.withDefault("events.jsonl"),
    Config.map((file) => path.resolve(DATA_DIR, file))
  );

  const telegramAccount = yield* loadTelegramAccount;
  const transcribe = yield* loadTranscribe;
  const api = yield* loadApi;

  return {
    allowedUserId,
    api,
    botToken,
    bwrapBin,
    claudeBin,
    codexBin,
    defaultTz,
    elevenLabsApiKey,
    eventLogPath,
    executorApiKey,
    executorMcpUrl,
    groqApiKey,
    maxBackgroundRuns,
    maxConcurrentRuns,
    piBin,
    projectsDir,
    socatBin,
    telegramAccount,
    transcribe,
    typesafeApiKey,
    workDir,
  } as const;
});

/**
 * AppConfig service: validated, typed, redacted bot configuration.
 * Provide `AppConfig.layer` at the composition root; yield `AppConfig`
 * downstream to read the resolved values.
 */
export class AppConfig extends Context.Service<
  AppConfig,
  Effect.Success<typeof load>
>()("@workspace/AppConfig") {
  static readonly layer = Layer.effect(AppConfig, load);
}
