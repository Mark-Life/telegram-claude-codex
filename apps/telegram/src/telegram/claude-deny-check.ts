import {
  claudeDeniedBotTools,
  decodeOwnerSettings,
  isInstalled,
  PROVIDER_SETTINGS,
  snapshotOf,
} from "@workspace/agent";
import type { DeniedTool } from "@workspace/agent";

import { applySettings, getSetting } from "../db/bridge";
import { effectiveProviders } from "../handlers/agent-bridge";
import { sendToNotifyRoute } from "../handlers/workspace";
import { t } from "../i18n";
import { logWarning } from "../log";
import { workDir } from "../work-dir";

/** What is denied, as the notice row keeps it: one `tool@file` per line. */
const fingerprintOf = (denied: readonly DeniedTool[]) =>
  denied.map(({ file, tool }) => `${tool}@${file}`).join("\n");

/** The owner's notice: each denied tool, why the bot needs it, the fix. */
const noticeText = (denied: readonly DeniedTool[]) => {
  const copy = t().startup.claudeDenied;
  return [
    copy.head,
    ...denied.map(({ file, tool }) =>
      copy.line({ file, tool, why: copy.why[tool] })
    ),
    copy.fix,
  ].join("\n");
};

/**
 * Warn when the account's Claude settings deny a tool the bot relies on
 * (`claudeDeniedBotTools`): a full run with Claude's own setup on reads
 * those files, and a deny there wins over the bot's settings. Only with
 * Claude installed and its own setup on; the project files read are the
 * pinned `WORK_DIR`'s, the user's file always. Logged at every boot; the
 * owner is told once, and again only when what is denied changes. Nothing
 * here changes a run.
 */
export const warnClaudeDenies = async (ownerId: number) => {
  if (!isInstalled(snapshotOf(effectiveProviders().snapshots, "claude"))) {
    return;
  }
  const owner = decodeOwnerSettings(
    "claude",
    await getSetting(PROVIDER_SETTINGS.claude.key)
  );
  const denied = claudeDeniedBotTools({ owner, projectDir: workDir() });
  for (const { file, tool } of denied) {
    logWarning(
      `Claude settings deny ${tool} in ${file}: full runs with own setup lose it, and the bot cannot override a deny.`
    );
  }
  const fingerprint = fingerprintOf(denied);
  const told = (await getSetting("claude_deny_notice")) ?? "";
  if (fingerprint === told) {
    return;
  }
  if (denied.length > 0) {
    await sendToNotifyRoute({ ownerId, text: noticeText(denied) });
  }
  await applySettings([
    {
      key: "claude_deny_notice",
      value: fingerprint.length === 0 ? null : fingerprint,
    },
  ]);
};
