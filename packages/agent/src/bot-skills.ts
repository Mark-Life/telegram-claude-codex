import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { dataPath } from "@workspace/env/paths";
import { Effect } from "effect";

import { logOutside } from "./log-sink";
import { piAgentDir } from "./pi-account";
import { claudeConfigDir } from "./state-roots";
import type { RunAccess } from "./types";

/**
 * `packages/agent`, which is also a Claude plugin named `bot`
 * (`.claude-plugin/plugin.json`). Its `skills/` holds how a run uses the
 * helper scripts beside it, plus links to the repo's self-update and
 * upstream-sync skills, and is the root Codex adds to its own list.
 */
const BOT_PLUGIN_DIR = fileURLToPath(new URL("../", import.meta.url));

/** The `name` in `.claude-plugin/plugin.json`: Claude lists `bot:<skill>`. */
const BOT_PLUGIN = "bot";

/** The bot's skills root, as Codex is given it. */
const BOT_SKILLS_DIR = path.join(BOT_PLUGIN_DIR, "skills");

/**
 * Every skill the bot offers, to the owner's runs and executors' alike: an
 * executor administers the bot as the owner does (access, identity, its code
 * and updates). A fork's own skills under the root are not among them.
 */
export const BOT_SKILLS = [
  "bot-api-keys",
  "bot-reminders",
  "bot-send-file",
  "bot-send-voice",
  "bot-tasks",
  "bot-access",
  "bot-profile",
  "self-update",
  "upstream-sync",
] as const;

type BotSkill = (typeof BOT_SKILLS)[number];

/**
 * What an operator run without `adminScripts` (an executor group) is
 * offered: sending into its chat. Reminders and tasks are the owner's own
 * lists, and the rest administers the bot.
 */
const DELIVERY_SKILLS: ReadonlySet<BotSkill> = new Set([
  "bot-send-file",
  "bot-send-voice",
]);

/** A skill's file, through the link when the skill lives in `.agents/skills`. */
export const botSkillFile = (skill: BotSkill) =>
  path.join(BOT_SKILLS_DIR, skill, "SKILL.md");

/**
 * Whether a run works on the operator profile: the owner's, or an executor's
 * (workspace memory granted). Only those runs have the whole machine, so only
 * they can read the bot's repo at all.
 */
export const isOperatorRun = (access: RunAccess) =>
  access.adminScripts || access.workspaceMemory === "executor";

/**
 * The bot's skills a run is offered: all of them for the owner's and an
 * executor's runs, only the delivery ones without `adminScripts` (an
 * executor group), none for any other. `bot-api-keys` only with the Telegram
 * account: only such a run is told whom it works for (`BOT_TASK_AUTHOR_ID`,
 * `run-env.ts`), which the apikeys CLI needs. The workspace forum and a task
 * without the account use `/apikeys` in the private chat instead.
 */
export const botSkillsFor = (access: RunAccess): readonly BotSkill[] => {
  if (!isOperatorRun(access)) {
    return [];
  }
  return BOT_SKILLS.filter(
    (skill) =>
      (access.adminScripts || DELIVERY_SKILLS.has(skill)) &&
      (access.telegramAccount || skill !== "bot-api-keys")
  );
};

/** The skill directories under `dir`: each one holding a `SKILL.md`. */
const skillsIn = (dir: string) => {
  try {
    return readdirSync(dir).filter((entry) =>
      existsSync(path.join(dir, entry, "SKILL.md"))
    );
  } catch {
    return [];
  }
};

/** A skill's `SKILL.md` with every link resolved. */
const realSkillFile = (dir: string, skill: string) =>
  realpathSync(path.join(dir, skill, "SKILL.md"));

/** The skills roots a Codex run adds to its server: the bot's, when offered any. */
export const codexSkillRoots = (access: RunAccess) =>
  botSkillsFor(access).length > 0 ? [BOT_SKILLS_DIR] : [];

/**
 * The skills under the bot's root a Codex run must not offer, a fork's own
 * included, by real path: Codex tells skills apart by the file a link
 * resolves to, and lists a plugin's skills under a prefixed name. A run with
 * no root has nothing to hide.
 */
export const codexHiddenSkills = (access: RunAccess) => {
  const offered: readonly string[] = botSkillsFor(access);
  if (offered.length === 0) {
    return [];
  }
  return skillsIn(BOT_SKILLS_DIR)
    .filter((skill) => !offered.includes(skill))
    .map((skill) => realSkillFile(BOT_SKILLS_DIR, skill));
};

/**
 * The skill files a pi run loads with `--skill`, which still load under
 * `--no-skills`: exactly the bot's skills it is offered, none otherwise.
 */
export const piSkillFiles = (access: RunAccess) =>
  botSkillsFor(access).map(botSkillFile);

/** The plugin name Claude lists the user's workspace skills under. */
const WORKSPACE_PLUGIN = "workspace";

/** Where the user keeps their own skills, relative to the run's directory. */
export const WORKSPACE_SKILLS = ".agents/skills";

/**
 * What the Claude CLI turns into `-` in a plugin skill's name, which it takes
 * from the folder: the filter has to name the skill the same way.
 */
const NOT_IN_SKILL_NAME = /[^A-Za-z0-9_-]/gu;

/** How many hex digits of the workspace's hash name its plugin directory. */
const PLUGIN_KEY_LENGTH = 16;

/** A link at `link` to `target`, made once and remade when it points elsewhere. */
const ensureLink = (link: string, target: string) => {
  try {
    symlinkSync(target, link);
  } catch {
    // Made already, perhaps by a run that started at the same moment; one
    // that points elsewhere is made again. Anything else throws here.
    if (readlinkSync(link) !== target) {
      unlinkSync(link);
      symlinkSync(target, link);
    }
  }
};

/**
 * A plugin directory in `.data` named by the hash of `key`: a manifest
 * naming it `name`, made once and left for later runs.
 */
const pluginRoot = (input: { key: string; name: string }) => {
  const hash = createHash("sha256").update(input.key).digest("hex");
  const root = dataPath(
    path.join("claude-plugins", hash.slice(0, PLUGIN_KEY_LENGTH))
  );
  const manifest = path.join(root, ".claude-plugin", "plugin.json");
  if (!existsSync(manifest)) {
    mkdirSync(path.dirname(manifest), { recursive: true });
    writeFileSync(manifest, JSON.stringify({ name: input.name }));
  }
  return root;
};

/**
 * A plugin that lists the user's workspace skills to Claude, which never
 * reads `.agents/skills` and, isolated (`settingSources: []`), loads no skill
 * of its own accord. Codex finds them in the run's directory by itself. The
 * plugin is a directory in `.data` per workspace: a manifest naming it
 * `workspace` and a link to the skills.
 */
const workspacePluginRoot = (skillsDir: string) => {
  const root = pluginRoot({ key: skillsDir, name: WORKSPACE_PLUGIN });
  ensureLink(path.join(root, "skills"), path.resolve(skillsDir));
  return root;
};

/**
 * The bot's plugin as a full run with its own setup loads it: no skills
 * filter is set there, since it would hide the account's own skills, so the
 * plugin holds only the skills the run is offered, each a link, and a link
 * to the scripts beside them, which each skill finds from its own path.
 */
const offeredPluginRoot = (offered: readonly BotSkill[]) => {
  const root = pluginRoot({
    key: [BOT_PLUGIN_DIR, ...offered].join("\n"),
    name: BOT_PLUGIN,
  });
  mkdirSync(path.join(root, "skills"), { recursive: true });
  for (const skill of offered) {
    ensureLink(
      path.join(root, "skills", skill),
      path.join(BOT_SKILLS_DIR, skill)
    );
  }
  ensureLink(path.join(root, "scripts"), path.join(BOT_PLUGIN_DIR, "scripts"));
  return root;
};

/** `projectDir` and every directory above it. */
const upFrom = (projectDir: string): readonly string[] => {
  const dir = path.resolve(projectDir);
  const parent = path.dirname(dir);
  return parent === dir ? [dir] : [dir, ...upFrom(parent)];
};

/**
 * Where Claude finds skills by itself once it reads the account's settings:
 * the user's, and each `.claude/skills` from the run's directory up.
 */
const nativeSkillDirs = (projectDir: string) => [
  path.join(claudeConfigDir(), "skills"),
  ...upFrom(projectDir).map((dir) => path.join(dir, ".claude", "skills")),
];

/** The real `SKILL.md` of every skill under each of `dirs`. */
const realSkillFiles = (dirs: readonly string[]) =>
  new Set(
    dirs.flatMap((dir) =>
      skillsIn(dir).map((skill) => realSkillFile(dir, skill))
    )
  );

/**
 * Where pi finds skills by itself in a full run: the user's, the run's
 * `.pi/skills`, and each `.agents/skills` from the run's directory up (pi
 * stops at the repository root; going on to `/` finds more, never less).
 */
const piDiscoveredDirs = (projectDir: string) => [
  path.join(piAgentDir(), "skills"),
  path.join(homedir(), WORKSPACE_SKILLS),
  path.join(projectDir, ".pi", "skills"),
  ...upFrom(projectDir).map((dir) => path.join(dir, WORKSPACE_SKILLS)),
];

/**
 * The bot's skill files a pi run loads with `--skill`. A full run with its
 * own setup (`native`) discovers skills as pi does in a terminal: the
 * owner's and an executor's runs are offered every bot skill, so discovery
 * never finds one the run must not have, and a bot skill pi finds by itself
 * is not loaded a second time.
 */
export const piSkills = (input: {
  access: RunAccess;
  native: boolean;
  projectDir: string;
}) => {
  if (!input.native) {
    return piSkillFiles(input.access);
  }
  const found = realSkillFiles(piDiscoveredDirs(input.projectDir));
  return botSkillsFor(input.access)
    .filter((skill) => !found.has(realSkillFile(BOT_SKILLS_DIR, skill)))
    .map(botSkillFile);
};

/**
 * The workspace's own skills as a Claude plugin, the bot's own left out: a
 * run in the bot's repo finds them there too, and they are offered through
 * the bot's plugin or not at all. A run that reads the account's settings
 * (`native`) also leaves out what Claude lists by itself, so a skill linked
 * from a `.claude/skills` is not listed twice. A workspace whose plugin
 * cannot be made costs the run those skills, never the run.
 */
const workspaceSkills = (projectDir: string, native: boolean) => {
  const workspaceDir = path.join(projectDir, WORKSPACE_SKILLS);
  try {
    const listed = realSkillFiles([
      BOT_SKILLS_DIR,
      ...(native ? nativeSkillDirs(projectDir) : []),
    ]);
    const found = skillsIn(workspaceDir).filter(
      (skill) => !listed.has(realSkillFile(workspaceDir, skill))
    );
    if (found.length === 0) {
      return { plugins: [], skills: [] };
    }
    return {
      plugins: [
        {
          path: workspacePluginRoot(workspaceDir),
          skipMcpDiscovery: true,
          type: "local" as const,
        },
      ],
      skills: found.map(
        (skill) =>
          `${WORKSPACE_PLUGIN}:${skill.replaceAll(NOT_IN_SKILL_NAME, "-")}`
      ),
    };
  } catch (error) {
    logOutside(
      Effect.logWarning("workspace skills left out", {
        error: String(error),
        workspaceDir,
      })
    );
    return { plugins: [], skills: [] };
  }
};

/**
 * What a Claude run loads to list its skills natively: the bot's plugin and
 * the workspace's, and the skills filter naming exactly those it is offered,
 * since the CLI loads every skill a plugin has and the filter alone decides
 * what the model sees. A run that reads the account's settings (`native`)
 * sets no filter, which would hide the account's own skills: its bot plugin
 * holds only what it is offered instead. A run off the operator profile
 * loads neither.
 */
export const claudeBotSkills = (
  access: RunAccess,
  projectDir: string,
  native = false
): Pick<Options, "plugins" | "skills"> => {
  const offered = botSkillsFor(access);
  if (offered.length === 0) {
    return native ? { plugins: [] } : { plugins: [], skills: [] };
  }
  const workspace = workspaceSkills(projectDir, native);
  if (native) {
    return {
      plugins: [
        {
          path: offeredPluginRoot(offered),
          skipMcpDiscovery: true,
          type: "local",
        },
        ...workspace.plugins,
      ],
    };
  }
  const plugins = [
    { path: BOT_PLUGIN_DIR, skipMcpDiscovery: true, type: "local" as const },
  ];
  const skills = offered.map((skill) => `${BOT_PLUGIN}:${skill}`);
  return {
    plugins: [...plugins, ...workspace.plugins],
    skills: [...skills, ...workspace.skills],
  };
};

/**
 * Whether a skill the CLI reports at init came from one of these plugins. It
 * reports every skill a plugin holds, the filtered ones too.
 */
export const isPluginSkill = (skill: string) =>
  skill.startsWith(`${BOT_PLUGIN}:`) ||
  skill.startsWith(`${WORKSPACE_PLUGIN}:`);
