import type { AccessInfo } from "../access/context";
import { isOwner } from "../access/tier";
import { t } from "../i18n";

/**
 * What a voice note gets when transcription is off (no engine is ready): the
 * owner reads how to turn it on, anyone else to write instead. A group gets
 * nothing, as when a transcription fails there: the bot hears every voice
 * note in a group, addressed to it or not.
 */
export const voiceOffReply = ({ surface, tier }: AccessInfo) => {
  if (surface === "group") {
    return null;
  }
  return isOwner(tier) ? t().voice.offOwner : t().voice.off;
};
